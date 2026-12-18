import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildOrderQrph, crc16CcittFalse, merchantAccountFingerprint, parseQrph, parseTlv, serializeTlv, type Tlv } from "./qrph";

// Synthetic codes in QR Ph shape (made-up account numbers). Real issued codes go in fixtures before
// "Scan to pay" is shown for an issuer (spec 36e acceptance).
function withCrc(fields: Tlv[]): string {
  const body = `${serializeTlv(fields)}6304`;
  return `${body}${crc16CcittFalse(body)}`;
}
const p2pAccount = serializeTlv([
  { tag: "00", value: "com.p2pqrpay" },
  { tag: "01", value: "GXCHPHM2XXX" },
  { tag: "03", value: "09171234417" },
]);
const P2P = withCrc([
  { tag: "00", value: "01" },
  { tag: "01", value: "11" },
  { tag: "27", value: p2pAccount },
  { tag: "52", value: "6016" },
  { tag: "53", value: "608" },
  { tag: "58", value: "PH" },
  { tag: "59", value: "MARIA D" },
  { tag: "60", value: "PAMPANGA" },
]);
const P2M = withCrc([
  { tag: "00", value: "01" },
  { tag: "01", value: "11" },
  { tag: "28", value: serializeTlv([{ tag: "00", value: "ph.ppmi.p2m" }, { tag: "01", value: "BANKPHMM" }, { tag: "03", value: "M123456" }]) },
  { tag: "52", value: "5999" },
  { tag: "53", value: "608" },
  { tag: "54", value: "50.00" },
  { tag: "58", value: "PH" },
  { tag: "59", value: "SUNNY SHOP" },
  { tag: "60", value: "ANGELES" },
  { tag: "62", value: serializeTlv([{ tag: "01", value: "BILL1" }, { tag: "05", value: "OLDREF" }, { tag: "08", value: "Goods" }]) },
]);

describe("crc16CcittFalse", () => {
  it("matches the standard check value", () => assert.equal(crc16CcittFalse("123456789"), "29B1"));
});

describe("parseQrph", () => {
  it("reads a P2P and a P2M code", () => {
    const a = parseQrph(P2P);
    const b = parseQrph(P2M);
    assert.ok(a.ok && b.ok);
    assert.equal(a.qr.kind, "p2p");
    assert.equal(a.qr.merchantName, "MARIA D");
    assert.equal(a.qr.dynamic, false);
    assert.equal(b.qr.kind, "p2m");
    assert.equal(b.qr.hasAmount, true);
  });
  it("rejects damaged and foreign codes", () => {
    const flipped = P2P.slice(0, -1) + (P2P.endsWith("0") ? "1" : "0");
    assert.deepEqual(parseQrph(flipped), { ok: false, problem: "bad_crc" });
    assert.deepEqual(parseQrph(""), { ok: false, problem: "empty" });
    assert.deepEqual(parseQrph("https://example.com"), { ok: false, problem: "not_qrph" });
    const sgd = withCrc([{ tag: "00", value: "01" }, { tag: "27", value: p2pAccount }, { tag: "53", value: "702" }, { tag: "58", value: "SG" }]);
    assert.deepEqual(parseQrph(sgd), { ok: false, problem: "not_qrph" });
    const noAccount = withCrc([{ tag: "00", value: "01" }, { tag: "53", value: "608" }, { tag: "58", value: "PH" }]);
    assert.deepEqual(parseQrph(noAccount), { ok: false, problem: "no_merchant_account" });
    assert.deepEqual(parseQrph("000201" + "01021"), { ok: false, problem: "bad_structure" });
  });
});

describe("buildOrderQrph", () => {
  it("adds amount and order number, keeps the account byte-for-byte, re-signs", () => {
    const src = parseQrph(P2P);
    assert.ok(src.ok);
    const out = buildOrderQrph(src.qr, { amountCentavos: 125050, reference: "SUN-0043" });
    const back = parseQrph(out);
    assert.ok(back.ok, "edited code must parse with a valid CRC");
    assert.equal(merchantAccountFingerprint(back.qr), merchantAccountFingerprint(src.qr));
    const get = (t: string) => back.qr.fields.find((f) => f.tag === t)?.value;
    assert.equal(get("01"), "12");
    assert.equal(get("54"), "1250.50");
    assert.deepEqual(parseTlv(get("62")!), [{ tag: "05", value: "SUN-0043" }]);
    // Tags stay in ascending order.
    const tags = back.qr.fields.map((f) => Number(f.tag));
    assert.deepEqual(tags, [...tags].sort((x, y) => x - y));
  });
  it("replaces an existing amount and reference but keeps other additional-data fields", () => {
    const src = parseQrph(P2M);
    assert.ok(src.ok);
    const back = parseQrph(buildOrderQrph(src.qr, { amountCentavos: 89000, reference: "SUN-0044" }));
    assert.ok(back.ok);
    assert.equal(back.qr.fields.filter((f) => f.tag === "54").length, 1);
    assert.equal(back.qr.fields.find((f) => f.tag === "54")?.value, "890.00");
    assert.deepEqual(parseTlv(back.qr.fields.find((f) => f.tag === "62")!.value), [
      { tag: "01", value: "BILL1" },
      { tag: "05", value: "SUN-0044" },
      { tag: "08", value: "Goods" },
    ]);
    assert.equal(merchantAccountFingerprint(back.qr), merchantAccountFingerprint(src.qr));
  });
  it("refuses zero or fractional amounts", () => {
    const src = parseQrph(P2P);
    assert.ok(src.ok);
    assert.throws(() => buildOrderQrph(src.qr, { amountCentavos: 0, reference: "X" }));
    assert.throws(() => buildOrderQrph(src.qr, { amountCentavos: 1.5, reference: "X" }));
  });
});
