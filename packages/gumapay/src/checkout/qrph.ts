/**
 * Per-order QR Ph (spec 36e). We start from the QR Ph code the shop's own bank or e-wallet issued and
 * change only three things: point of initiation → dynamic, the amount, and the reference (the order
 * number). The merchant account fields — the part that decides where money lands — are kept
 * byte-for-byte. GumaPay never builds a merchant account field itself.
 *
 * Format: EMVCo merchant-presented QR, a list of TLVs (2-digit tag, 2-digit length, value), ending in
 * tag 63 = CRC-16/CCITT-FALSE over everything before the CRC value.
 */

export interface Tlv {
  tag: string;
  value: string;
}

export type QrphKind = "p2m" | "p2p" | "unknown";

export interface ParsedQrph {
  /** Top-level fields in their original order, without the CRC (63). */
  fields: Tlv[];
  kind: QrphKind;
  merchantName: string | null;
  merchantCity: string | null;
  /** True when the code already carries a fixed amount (tag 54). */
  hasAmount: boolean;
  dynamic: boolean;
}

export type QrphProblem =
  | "empty"
  | "not_ascii"
  | "bad_structure"
  | "bad_crc"
  | "not_qrph"
  | "no_merchant_account"
  | "too_long";

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF), upper-case hex, as EMVCo requires. */
export function crc16CcittFalse(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Splits a TLV string. Returns null when the lengths don't add up exactly. */
export function parseTlv(text: string): Tlv[] | null {
  const out: Tlv[] = [];
  let i = 0;
  while (i < text.length) {
    if (i + 4 > text.length) return null;
    const tag = text.slice(i, i + 2);
    const lenText = text.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenText)) return null;
    const len = Number(lenText);
    const value = text.slice(i + 4, i + 4 + len);
    if (value.length !== len) return null;
    out.push({ tag, value });
    i += 4 + len;
  }
  return out;
}

function tlv(tag: string, value: string): string {
  if (value.length > 99) throw new Error(`QR field ${tag} is too long`);
  return `${tag}${String(value.length).padStart(2, "0")}${value}`;
}

export function serializeTlv(fields: Tlv[]): string {
  return fields.map((f) => tlv(f.tag, f.value)).join("");
}

/** Merchant account information templates are tags 26–51 (02–25 are card-scheme ids). */
function isMerchantAccountTag(tag: string): boolean {
  const n = Number(tag);
  return n >= 26 && n <= 51;
}

function guidOf(value: string): string {
  const sub = parseTlv(value);
  return sub?.find((s) => s.tag === "00")?.value.toLowerCase() ?? "";
}

/**
 * Reads and checks a QR Ph string (what a QR scanner returns). Only accepts a code whose CRC is right,
 * whose currency is PHP and country PH, and that has a merchant account template.
 */
export function parseQrph(raw: string): { ok: true; qr: ParsedQrph } | { ok: false; problem: QrphProblem } {
  const text = raw.trim();
  if (!text) return { ok: false, problem: "empty" };
  if (text.length > 512) return { ok: false, problem: "too_long" };
  if (!/^[\x20-\x7e]+$/.test(text)) return { ok: false, problem: "not_ascii" };
  if (!text.startsWith("000201")) return { ok: false, problem: "not_qrph" };

  const all = parseTlv(text);
  if (!all || all.length < 3) return { ok: false, problem: "bad_structure" };
  const crcField = all[all.length - 1]!;
  if (crcField.tag !== "63" || crcField.value.length !== 4) return { ok: false, problem: "bad_structure" };
  if (all.slice(0, -1).some((f) => f.tag === "63")) return { ok: false, problem: "bad_structure" };
  const body = text.slice(0, -4);
  if (crc16CcittFalse(body) !== crcField.value.toUpperCase()) return { ok: false, problem: "bad_crc" };

  const fields = all.slice(0, -1);
  const get = (tag: string) => fields.find((f) => f.tag === tag)?.value ?? null;
  if (get("53") !== "608" || get("58") !== "PH") return { ok: false, problem: "not_qrph" };
  const accounts = fields.filter((f) => isMerchantAccountTag(f.tag));
  if (accounts.length === 0) return { ok: false, problem: "no_merchant_account" };

  // Known QR Ph GUIDs: P2M "ph.ppmi.p2m", P2P "com.p2pqrpay". Confirm with real codes (spec 36e).
  const guids = accounts.map((a) => guidOf(a.value));
  const kind: QrphKind = guids.some((g) => g.includes("p2pqrpay"))
    ? "p2p"
    : guids.some((g) => g.includes("p2m") || g.startsWith("ph.ppmi"))
      ? "p2m"
      : "unknown";

  return {
    ok: true,
    qr: {
      fields,
      kind,
      merchantName: get("59"),
      merchantCity: get("60"),
      hasAmount: get("54") !== null,
      dynamic: get("01") === "12",
    },
  };
}

export interface OrderQrInput {
  /** Amount due, in centavos (> 0). */
  amountCentavos: number;
  /** Shown to the buyer's app and, if the issuer passes it on, on the shop's statement. */
  reference: string;
}

/**
 * The per-order QR string: same merchant account fields as the shop's code, dynamic, with the amount
 * and the reference (tag 62, sub-tag 05 "reference label") set, and a fresh CRC.
 */
export function buildOrderQrph(qr: ParsedQrph, input: OrderQrInput): string {
  if (!Number.isSafeInteger(input.amountCentavos) || input.amountCentavos <= 0) throw new Error("Amount must be positive centavos");
  const amount = `${Math.floor(input.amountCentavos / 100)}.${String(input.amountCentavos % 100).padStart(2, "0")}`;
  if (amount.length > 13) throw new Error("Amount too large for QR Ph");
  const reference = input.reference.replace(/[^\x20-\x7e]/g, "").slice(0, 25);

  const out: Tlv[] = [];
  let amountPlaced = false;
  let referencePlaced = false;

  const additional = (existing: string | null): string => {
    const sub = (existing ? parseTlv(existing) : []) ?? [];
    const kept = sub.filter((s) => s.tag !== "05");
    const merged = [...kept, { tag: "05", value: reference }].sort((a, b) => a.tag.localeCompare(b.tag));
    return serializeTlv(merged);
  };

  for (const f of qr.fields) {
    if (f.tag === "01") {
      out.push({ tag: "01", value: "12" });
      continue;
    }
    if (f.tag === "54") continue; // replaced below
    if (!amountPlaced && Number(f.tag) > 54) {
      out.push({ tag: "54", value: amount });
      amountPlaced = true;
    }
    if (f.tag === "62") {
      if (reference) out.push({ tag: "62", value: additional(f.value) });
      else out.push(f);
      referencePlaced = true;
      continue;
    }
    if (!referencePlaced && reference && Number(f.tag) > 62) {
      out.push({ tag: "62", value: additional(null) });
      referencePlaced = true;
    }
    out.push(f);
  }
  if (!out.some((f) => f.tag === "01")) out.splice(1, 0, { tag: "01", value: "12" });
  if (!amountPlaced) out.push({ tag: "54", value: amount });
  if (!referencePlaced && reference) out.push({ tag: "62", value: additional(null) });

  const body = `${serializeTlv(out)}6304`;
  return `${body}${crc16CcittFalse(body)}`;
}

/** The merchant account templates of a code, joined — used to prove an edit never touched them. */
export function merchantAccountFingerprint(qr: ParsedQrph): string {
  return serializeTlv(qr.fields.filter((f) => isMerchantAccountTag(f.tag)));
}

export const QRPH_PROBLEM_TEXT: Record<QrphProblem, string> = {
  empty: "No QR code found in that image.",
  not_ascii: "That QR code has characters a QR Ph code can't have.",
  bad_structure: "That doesn't look like a QR Ph code.",
  bad_crc: "That QR code is damaged (its check digits don't match). Take a fresh screenshot from your app.",
  not_qrph: "That isn't a Philippine QR Ph code (PHP, PH). Use the QR from your GCash, Maya or bank app.",
  no_merchant_account: "That QR code has no account in it. Use the 'Receive money' QR from your app.",
  too_long: "That QR code is too long to be a QR Ph code.",
};
