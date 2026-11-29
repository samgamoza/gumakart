/**
 * Phase 35a: compare what the AI read on a payment screenshot with the order — in code, never by the AI.
 *
 * Rules (docs/PHASE-35-SPEC.md):
 * - Seller help only. Nothing here confirms a payment.
 * - Show what doesn't match. Never call a screenshot fake.
 * - A value the AI couldn't read is "couldn't read", never a pass.
 */
import type { PaymentProofFlag, PaymentProofVerdict } from "../schema/index";

export type ProofWallet = "gcash" | "maya" | "bank" | "instapay" | "other" | "unknown";

/** What the vision model read, after parsing (null = not readable / not shown). */
export interface PaymentProofReading {
  wallet: ProofWallet;
  amount: number | null;
  reference: string | null;
  /** ISO time; a time with no offset is Manila time. */
  paidAt: string | null;
  recipientName: string | null;
  recipientLast4: string | null;
  /** Status words printed on the receipt ("Sent", "Successful", "Pending"…). */
  statusText: string | null;
}

export interface ProofReceivingAccounts {
  gcashNumber?: string;
  gcashName?: string;
  mayaNumber?: string;
  mayaName?: string;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
}

export interface ProofOrderFacts {
  orderNumber: string;
  /** Amount the buyer owes by transfer: total − gift card / store credit. */
  amountDue: number;
  createdAt: Date;
  /** gcash | maya | bank_transfer | gotyme | … as chosen at checkout. */
  paymentMethod: string | null;
}

export interface ProofReferenceUse {
  /** Order number at this shop that used the same reference, if any. */
  sameShopOrderNumber: string | null;
  /** Another Guma Kart shop has an order with the same reference (no details shown). */
  otherShop: boolean;
}

export interface PaymentProofComparison {
  verdict: PaymentProofVerdict;
  flags: PaymentProofFlag[];
}

const MANILA_OFFSET = "+08:00";
const CLOCK_SLACK_MS = 10 * 60_000;
const EDITOR_SOFTWARE = /photoshop|lightroom|snapseed|picsart|canva|gimp|pixlr|facetune|meitu|vsco|polarr|fotor|remini|afterlight|airbrush|inshot|photoroom|picmonkey|befunky|affinity|paint\.net|pixelmator/i;

export function formatPesos(n: number): string {
  return `₱${n.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function digits(s: string | null | undefined): string {
  return (s ?? "").replace(/\D/g, "");
}

/** Upper-case letters and digits only; GCash/Maya print references with spaces. */
export function normalizeProofReference(raw: string | null | undefined): string | null {
  const s = (raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.length < 6 || s.length > 40) return null;
  return s;
}

/** Parses the AI's time; a value with no offset is read as Manila time. Null when unusable. */
export function parseProofTime(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const hasOffset = /(Z|[+-]\d{2}:?\d{2})$/i.test(s);
  const withTime = s.length <= 10 ? `${s}T00:00:00` : s;
  const d = new Date(hasOffset ? withTime : `${withTime}${MANILA_OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function methodWallet(method: string | null): ProofWallet | null {
  const m = (method ?? "").toLowerCase();
  if (m.includes("gcash")) return "gcash";
  if (m.includes("maya") || m.includes("paymaya")) return "maya";
  if (m.includes("bank") || m.includes("gotyme") || m.includes("instapay")) return "bank";
  return null;
}

const WALLET_LABEL: Record<ProofWallet, string> = {
  gcash: "GCash",
  maya: "Maya",
  bank: "bank",
  instapay: "InstaPay",
  other: "other app",
  unknown: "unknown app",
};

export function walletLabel(w: string | null | undefined): string {
  return WALLET_LABEL[(w ?? "unknown") as ProofWallet] ?? "unknown app";
}

/** The shop's receiving account for the wallet on the screenshot (InstaPay lands in the bank account). */
function receivingFor(w: ProofWallet, acc: ProofReceivingAccounts): { number: string; name: string } | null {
  const pick = (number?: string, name?: string) => (digits(number).length >= 4 || (name ?? "").trim() ? { number: digits(number), name: (name ?? "").trim() } : null);
  if (w === "gcash") return pick(acc.gcashNumber, acc.gcashName);
  if (w === "maya") return pick(acc.mayaNumber, acc.mayaName);
  if (w === "bank" || w === "instapay") return pick(acc.bankAccountNumber, acc.bankAccountName);
  return null;
}

/**
 * Lenient name check for masked receipts ("MA****A D."): the first letters must match, and the receipt's
 * last initial must match the start of any later word of the shop's account name (so "Dela Cruz" counts as
 * D or C). Returns null when either side has too little to compare.
 */
export function namesLookAlike(onReceipt: string, onFile: string): boolean | null {
  const words = (s: string) => s.toUpperCase().replace(/[^A-ZÑ* ]/g, " ").split(/\s+/).filter((w) => w.replace(/\*/g, "").length > 0);
  const a = words(onReceipt);
  const b = words(onFile);
  if (a.length === 0 || b.length === 0) return null;
  const firstA = a[0]!.replace(/\*/g, "")[0];
  const lastA = a[a.length - 1]!.replace(/\*/g, "")[0];
  if (firstA !== b[0]![0]) return false;
  if (a.length === 1 || b.length === 1) return true;
  return b.slice(1).some((w) => w[0] === lastA);
}

/** True when the image's EXIF "Software" names a photo editor. Phone screenshots normally carry none. */
export function isEditorSoftware(software: string | null | undefined): boolean {
  return Boolean(software && EDITOR_SOFTWARE.test(software));
}

export function comparePaymentProof(input: {
  reading: PaymentProofReading;
  order: ProofOrderFacts;
  receiving: ProofReceivingAccounts;
  referenceUse: ProofReferenceUse;
  imageSoftware?: string | null;
  now?: Date;
}): PaymentProofComparison {
  const { reading, order, receiving, referenceUse } = input;
  const now = input.now ?? new Date();
  const flags: PaymentProofFlag[] = [];
  const warn = (code: string, text: string) => flags.push({ code, severity: "warn", text });
  const note = (code: string, text: string) => flags.push({ code, severity: "note", text });

  if (reading.amount === null && reading.reference === null) {
    warn("unreadable", "Couldn't read this screenshot. Check it yourself in your app.");
    return { verdict: "unreadable", flags };
  }

  // Amount
  if (reading.amount === null) {
    warn("amount_unreadable", "Couldn't read the amount. Check the screenshot yourself.");
  } else {
    const diff = Math.round((reading.amount - order.amountDue) * 100) / 100;
    if (Math.abs(diff) >= 0.01 && Math.abs(diff) <= 1) {
      note("amount_rounding", `Amount is ${formatPesos(reading.amount)}; order total is ${formatPesos(order.amountDue)} (off by ${formatPesos(Math.abs(diff))}).`);
    } else if (diff < -1) {
      warn("amount_short", `Amount on screenshot is ${formatPesos(reading.amount)}; order total is ${formatPesos(order.amountDue)}.`);
    } else if (diff > 1) {
      note("amount_over", `Amount on screenshot is ${formatPesos(reading.amount)}, more than the order total of ${formatPesos(order.amountDue)}.`);
    }
  }

  // Reference
  if (reading.reference === null) {
    warn("reference_unreadable", "Couldn't read a reference number.");
  } else {
    if (reading.wallet === "gcash" && digits(reading.reference).length !== 13) {
      note("reference_format", "GCash references are usually 13 digits. Double-check this one in your GCash app.");
    }
    if (referenceUse.sameShopOrderNumber) {
      warn("reference_reused", `This reference was already used on order ${referenceUse.sameShopOrderNumber}.`);
    } else if (referenceUse.otherShop) {
      warn("reference_reused_elsewhere", "This reference was already used on another Guma Kart order.");
    }
  }

  // Recipient
  const account = receivingFor(reading.wallet, receiving);
  if (account) {
    const fileLast4 = account.number.slice(-4);
    if (reading.recipientLast4 && fileLast4.length === 4) {
      if (reading.recipientLast4 !== fileLast4) {
        warn("recipient_mismatch", `Sent to •••• ${reading.recipientLast4}, not your ${walletLabel(reading.wallet)} •••• ${fileLast4}.`);
      }
    } else if (reading.recipientName && account.name) {
      if (namesLookAlike(reading.recipientName, account.name) === false) {
        warn("recipient_name_mismatch", `Sent to "${reading.recipientName}", which doesn't look like your account name (${account.name}).`);
      }
    } else {
      note("recipient_unreadable", "Couldn't read who received the money.");
    }
  }

  // Wallet vs what the buyer chose
  const chosen = methodWallet(order.paymentMethod);
  const shown = reading.wallet === "instapay" ? "bank" : reading.wallet;
  if (chosen && shown !== "unknown" && shown !== "other" && shown !== chosen) {
    note("wallet_differs", `Screenshot looks like ${walletLabel(reading.wallet)}, but the buyer chose ${walletLabel(chosen)} at checkout.`);
  }

  // Time
  const paidAt = parseProofTime(reading.paidAt);
  if (paidAt) {
    if (paidAt.getTime() < order.createdAt.getTime() - CLOCK_SLACK_MS) {
      warn("paid_before_order", "The payment time on the screenshot is before this order was placed.");
    } else if (paidAt.getTime() > now.getTime() + CLOCK_SLACK_MS) {
      warn("paid_in_future", "The payment time on the screenshot is later than now.");
    }
  }

  // Status words
  if (reading.statusText && /pending|failed|declined|processing|cancel/i.test(reading.statusText)) {
    warn("not_successful", `The screenshot says "${reading.statusText.slice(0, 40)}", not sent or successful.`);
  }

  // File metadata (never a guess: only when the file names an editor)
  if (isEditorSoftware(input.imageSoftware)) {
    warn("edited_image", `The image was saved by an editing app (${input.imageSoftware!.slice(0, 40)}).`);
  }

  const hasWarn = flags.some((f) => f.severity === "warn");
  return { verdict: hasWarn ? "check" : "match", flags };
}

/** One-line summary for the seller when everything matches. */
export function matchSummary(input: {
  reading: PaymentProofReading;
  receiving: ProofReceivingAccounts;
}): string {
  const r = input.reading;
  const parts: string[] = [];
  if (r.amount !== null) parts.push(formatPesos(r.amount));
  const account = receivingFor(r.wallet, input.receiving);
  const last4 = account?.number.slice(-4);
  parts.push(`to ${walletLabel(r.wallet)}${last4 && last4.length === 4 ? ` •••• ${last4}` : ""}`);
  if (r.reference) parts.push(`ref ${r.reference}`);
  return parts.join(" ");
}

/**
 * Reads the EXIF "Software" tag (0x0131) from a JPEG's APP1 segment. Small and dependency-free:
 * returns null for PNG/WebP, files without EXIF, or anything malformed.
 */
export function readExifSoftware(bytes: Uint8Array): string | null {
  try {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let i = 2;
    while (i + 4 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1]!;
      const len = (bytes[i + 2]! << 8) | bytes[i + 3]!;
      if (marker === 0xda || len < 2) return null; // start of scan: no more metadata
      if (marker === 0xe1 && String.fromCharCode(...bytes.subarray(i + 4, i + 10)) === "Exif\0\0") {
        return readTiffSoftware(bytes.subarray(i + 10, i + 2 + len));
      }
      i += 2 + len;
    }
    return null;
  } catch {
    return null;
  }
}

function readTiffSoftware(t: Uint8Array): string | null {
  if (t.length < 8) return null;
  const little = t[0] === 0x49 && t[1] === 0x49;
  const big = t[0] === 0x4d && t[1] === 0x4d;
  if (!little && !big) return null;
  const u16 = (o: number) => (little ? t[o]! | (t[o + 1]! << 8) : (t[o]! << 8) | t[o + 1]!);
  const u32 = (o: number) => (little ? (t[o]! | (t[o + 1]! << 8) | (t[o + 2]! << 16) | (t[o + 3]! << 24)) >>> 0 : ((t[o]! << 24) | (t[o + 1]! << 16) | (t[o + 2]! << 8) | t[o + 3]!) >>> 0);
  const ifd = u32(4);
  if (ifd + 2 > t.length) return null;
  const count = u16(ifd);
  for (let n = 0; n < count; n++) {
    const e = ifd + 2 + n * 12;
    if (e + 12 > t.length) return null;
    if (u16(e) !== 0x0131 || u16(e + 2) !== 2) continue; // Software, ASCII
    const size = u32(e + 4);
    const start = size <= 4 ? e + 8 : u32(e + 8);
    if (start + size > t.length) return null;
    const text = String.fromCharCode(...t.subarray(start, start + size)).replace(/\0+$/, "").trim();
    return text ? text.slice(0, 80) : null;
  }
  return null;
}
