/**
 * Money in the engine is integer centavos. Never floats: "1,250.10" becomes 125010.
 */

/**
 * `dot`: 1,250.50 (PH default). `comma`: 1.250,50. `auto`: decide from the string; a value that could
 * be read both ways (e.g. "1.250" or "1,250") is read as `dot` unless it has exactly two digits after
 * the last separator.
 */
export type AmountStyle = "dot" | "comma" | "auto";

export interface ParsedAmount {
  centavos: number;
  /** True when the text showed a minus sign, parentheses or a trailing "-"/"DR". */
  negative: boolean;
}

const CURRENCY = /(?:PHP|Php|php|₱|P(?=\s?\d))/g;

/** Parses an amount cell. Returns null for blank or unreadable text (never guesses). */
export function parseAmount(raw: string, style: AmountStyle = "auto"): ParsedAmount | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = false;

  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(CURRENCY, "").trim();
  if (/\s*(DR|Dr|dr)$/.test(s)) {
    negative = true;
    s = s.replace(/\s*(DR|Dr|dr)$/, "");
  } else if (/\s*(CR|Cr|cr)$/.test(s)) {
    s = s.replace(/\s*(CR|Cr|cr)$/, "");
  }
  if (s.startsWith("-")) {
    negative = true;
    s = s.slice(1);
  } else if (s.endsWith("-")) {
    negative = true;
    s = s.slice(0, -1);
  } else if (s.startsWith("+")) {
    s = s.slice(1);
  }
  s = s.replace(/\s/g, "");
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const resolved = style === "auto" ? guessStyle(s) : style;
  const [thousands, decimal] = resolved === "comma" ? [".", ","] : [",", "."];

  if (s.split(decimal).length > 2) return null;
  const [intPartRaw, fracRaw = ""] = s.split(decimal) as [string, string?];
  const intPart = intPartRaw.split(thousands).join("");
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(fracRaw)) return null;
  // A grouped integer part must group in threes ("1,250" yes, "12,50" no).
  if (intPartRaw.includes(thousands) && !/^\d{1,3}(\D\d{3})*$/.test(intPartRaw)) return null;
  if (fracRaw.length > 2) return null;

  const centavos = Number(intPart || "0") * 100 + Number((fracRaw + "00").slice(0, 2));
  if (!Number.isSafeInteger(centavos)) return null;
  return { centavos, negative };
}

function guessStyle(s: string): "dot" | "comma" {
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) return lastComma > lastDot ? "comma" : "dot";
  if (lastComma >= 0) {
    // "1250,50" → comma decimal; "1,250" → dot style thousands.
    return s.length - lastComma - 1 === 2 && s.split(",").length === 2 ? "comma" : "dot";
  }
  return "dot";
}

/** 125010 → "1250.10", the form `numeric(12,2)` columns take. */
export function centavosToDecimal(centavos: number): string {
  const sign = centavos < 0 ? "-" : "";
  const abs = Math.abs(centavos);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** "1250.10" (from the database) → 125010. Throws on anything else: database values are trusted. */
export function decimalToCentavos(value: string): number {
  const parsed = parseAmount(value, "dot");
  if (!parsed) throw new Error(`Not a decimal amount: ${value}`);
  return parsed.negative ? -parsed.centavos : parsed.centavos;
}

/** ₱1,250.10 for seller-facing text. */
export function formatPeso(centavos: number): string {
  const sign = centavos < 0 ? "-" : "";
  const abs = Math.abs(centavos);
  const whole = Math.floor(abs / 100).toLocaleString("en-US");
  return `${sign}₱${whole}.${String(abs % 100).padStart(2, "0")}`;
}
