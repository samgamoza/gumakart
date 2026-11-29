import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  comparePaymentProof,
  isEditorSoftware,
  namesLookAlike,
  normalizeProofReference,
  parseProofTime,
  readExifSoftware,
  type PaymentProofReading,
  type ProofOrderFacts,
} from "./payment-proof";

const order: ProofOrderFacts = {
  orderNumber: "#1043",
  amountDue: 1250,
  createdAt: new Date("2026-11-29T06:00:00Z"), // 2:00 PM Manila
  paymentMethod: "gcash",
};
const receiving = { gcashNumber: "0917 555 4417", gcashName: "Maria Dela Cruz" };
const noReuse = { sameShopOrderNumber: null, otherShop: false };
const now = new Date("2026-11-29T07:00:00Z");

function reading(over: Partial<PaymentProofReading> = {}): PaymentProofReading {
  return {
    wallet: "gcash",
    amount: 1250,
    reference: "1023456789012",
    paidAt: "2026-11-29T14:14:00",
    recipientName: "MA****A D.",
    recipientLast4: "4417",
    statusText: "Sent via GCash",
    ...over,
  };
}

const codes = (r: ReturnType<typeof comparePaymentProof>) => r.flags.map((f) => f.code);

describe("comparePaymentProof", () => {
  it("everything matches → match, no flags", () => {
    const r = comparePaymentProof({ reading: reading(), order, receiving, referenceUse: noReuse, now });
    assert.equal(r.verdict, "match");
    assert.deepEqual(r.flags, []);
  });

  it("short amount is a warning with both amounts", () => {
    const r = comparePaymentProof({ reading: reading({ amount: 1200 }), order, receiving, referenceUse: noReuse, now });
    assert.equal(r.verdict, "check");
    assert.deepEqual(codes(r), ["amount_short"]);
    assert.match(r.flags[0]!.text, /₱1,200\.00.*₱1,250\.00/);
  });

  it("within ₱1 is only a note; overpaying is only a note", () => {
    assert.equal(comparePaymentProof({ reading: reading({ amount: 1249.5 }), order, receiving, referenceUse: noReuse, now }).verdict, "match");
    const over = comparePaymentProof({ reading: reading({ amount: 1300 }), order, receiving, referenceUse: noReuse, now });
    assert.equal(over.verdict, "match");
    assert.deepEqual(codes(over), ["amount_over"]);
  });

  it("amount due accounts for gift cards (caller passes total − gift card)", () => {
    const r = comparePaymentProof({ reading: reading({ amount: 1050 }), order: { ...order, amountDue: 1050 }, receiving, referenceUse: noReuse, now });
    assert.equal(r.verdict, "match");
  });

  it("wrong recipient number", () => {
    const r = comparePaymentProof({ reading: reading({ recipientLast4: "9981" }), order, receiving, referenceUse: noReuse, now });
    assert.deepEqual(codes(r), ["recipient_mismatch"]);
    assert.match(r.flags[0]!.text, /9981.*4417/);
  });

  it("falls back to the masked name when no number is shown", () => {
    const ok = comparePaymentProof({ reading: reading({ recipientLast4: null }), order, receiving, referenceUse: noReuse, now });
    assert.equal(ok.verdict, "match");
    const bad = comparePaymentProof({ reading: reading({ recipientLast4: null, recipientName: "JO**N S." }), order, receiving, referenceUse: noReuse, now });
    assert.deepEqual(codes(bad), ["recipient_name_mismatch"]);
  });

  it("no receiving account on file → recipient not checked", () => {
    const r = comparePaymentProof({ reading: reading({ recipientLast4: "9981" }), order, receiving: {}, referenceUse: noReuse, now });
    assert.equal(r.verdict, "match");
  });

  it("reused reference: same shop names the order, other shop names nothing", () => {
    const same = comparePaymentProof({ reading: reading(), order, receiving, referenceUse: { sameShopOrderNumber: "#1042", otherShop: false }, now });
    assert.deepEqual(codes(same), ["reference_reused"]);
    assert.match(same.flags[0]!.text, /#1042/);
    const other = comparePaymentProof({ reading: reading(), order, receiving, referenceUse: { sameShopOrderNumber: null, otherShop: true }, now });
    assert.deepEqual(codes(other), ["reference_reused_elsewhere"]);
    assert.doesNotMatch(other.flags[0]!.text, /#|shop:/);
  });

  it("payment time before the order (Manila time when no offset)", () => {
    const r = comparePaymentProof({ reading: reading({ paidAt: "2026-11-27T09:02:00" }), order, receiving, referenceUse: noReuse, now });
    assert.deepEqual(codes(r), ["paid_before_order"]);
    // 1:55 PM Manila is inside the 10-minute slack before a 2:00 PM order.
    assert.equal(comparePaymentProof({ reading: reading({ paidAt: "2026-11-29T13:55:00" }), order, receiving, referenceUse: noReuse, now }).verdict, "match");
  });

  it("payment time in the future", () => {
    const r = comparePaymentProof({ reading: reading({ paidAt: "2026-11-29T18:00:00" }), order, receiving, referenceUse: noReuse, now });
    assert.deepEqual(codes(r), ["paid_in_future"]);
  });

  it("unreadable amount and reference → unreadable, never a match", () => {
    const r = comparePaymentProof({ reading: reading({ amount: null, reference: null }), order, receiving, referenceUse: noReuse, now });
    assert.equal(r.verdict, "unreadable");
    const amountOnly = comparePaymentProof({ reading: reading({ amount: null }), order, receiving, referenceUse: noReuse, now });
    assert.equal(amountOnly.verdict, "check");
    assert.deepEqual(codes(amountOnly), ["amount_unreadable"]);
  });

  it("pending status, editing software, unusual GCash reference, wallet differs", () => {
    const r = comparePaymentProof({
      reading: reading({ statusText: "Pending", reference: "12345678", wallet: "maya", recipientLast4: null, recipientName: null }),
      order,
      receiving,
      referenceUse: noReuse,
      imageSoftware: "Adobe Photoshop 25.0",
      now,
    });
    assert.equal(r.verdict, "check");
    assert.deepEqual(codes(r).sort(), ["edited_image", "not_successful", "wallet_differs"].sort());
    const g = comparePaymentProof({ reading: reading({ reference: "12345678" }), order, receiving, referenceUse: noReuse, now });
    assert.deepEqual(codes(g), ["reference_format"]);
    assert.equal(g.verdict, "match");
  });

  it("seller text never says fake, fraud or scam", () => {
    const r = comparePaymentProof({
      reading: reading({ amount: 1, recipientLast4: "0000", paidAt: "2020-01-01T00:00:00", statusText: "Failed" }),
      order,
      receiving,
      referenceUse: { sameShopOrderNumber: "#1", otherShop: true },
      imageSoftware: "Snapseed",
      now,
    });
    for (const f of r.flags) assert.doesNotMatch(f.text, /fake|fraud|scam/i);
  });
});

describe("helpers", () => {
  it("normalizeProofReference strips spaces, rejects junk", () => {
    assert.equal(normalizeProofReference("1023 456 789 012"), "1023456789012");
    assert.equal(normalizeProofReference("ab-12"), null);
    assert.equal(normalizeProofReference(null), null);
  });
  it("parseProofTime: offset kept, none = Manila, junk = null", () => {
    assert.equal(parseProofTime("2026-11-29T14:14:00")!.toISOString(), "2026-11-29T06:14:00.000Z");
    assert.equal(parseProofTime("2026-11-29T06:14:00Z")!.toISOString(), "2026-11-29T06:14:00.000Z");
    assert.equal(parseProofTime("Nov 29"), null);
  });
  it("namesLookAlike compares initials of masked names", () => {
    assert.equal(namesLookAlike("MA****A D.", "Maria Dela Cruz"), true); // compound surname: D or C
    assert.equal(namesLookAlike("MA****A C.", "Maria Dela Cruz"), true);
    assert.equal(namesLookAlike("MA****A S.", "Maria Dela Cruz"), false);
    assert.equal(namesLookAlike("JO**N D.", "Maria Dela Cruz"), false);
    assert.equal(namesLookAlike("***", "Maria"), null);
  });
  it("isEditorSoftware", () => {
    assert.equal(isEditorSoftware("Adobe Photoshop 25.0"), true);
    assert.equal(isEditorSoftware("Android"), false);
    assert.equal(isEditorSoftware(null), false);
  });
  it("readExifSoftware reads tag 0x0131 from a minimal JPEG", () => {
    const sw = "Snapseed 2.0\0";
    // TIFF (little endian): header, IFD at 8 with one entry pointing to the string at 26.
    const tiff = new Uint8Array(26 + sw.length);
    tiff.set([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0]);
    tiff.set([1, 0], 8); // one entry
    tiff.set([0x31, 0x01, 2, 0, sw.length, 0, 0, 0, 26, 0, 0, 0], 10);
    tiff.set([...sw].map((c) => c.charCodeAt(0)), 26);
    const app1Payload = new Uint8Array([...[..."Exif\0\0"].map((c) => c.charCodeAt(0)), ...tiff]);
    const len = app1Payload.length + 2;
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...app1Payload, 0xff, 0xda, 0, 2]);
    assert.equal(readExifSoftware(jpeg), "Snapseed 2.0");
    assert.equal(readExifSoftware(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
  });
});
