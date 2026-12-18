/**
 * Statement dates. Philippine exports print local time with no zone; we read them as Asia/Manila
 * (UTC+8, no daylight saving) unless the text carries its own offset, and return a UTC Date.
 */

export type DateOrder = "ymd" | "mdy" | "dmy";

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const MANILA_OFFSET_MINUTES = 8 * 60;

interface DateParts {
  y: number;
  m: number;
  d: number;
}

interface TimeParts {
  h: number;
  min: number;
  s: number;
  /** Minutes east of UTC when the text says so (Z, +08:00); otherwise Manila. */
  offsetMinutes: number | null;
}

function fullYear(y: number): number {
  return y < 100 ? 2000 + y : y;
}

function validDate(p: DateParts): boolean {
  if (p.m < 1 || p.m > 12 || p.d < 1 || p.y < 2000 || p.y > 2100) return false;
  const last = new Date(Date.UTC(p.y, p.m, 0)).getUTCDate();
  return p.d <= last;
}

/** Numeric date with slashes, dashes or dots, in the given order. */
function numericDate(text: string, order: DateOrder): DateParts | null {
  const m = /^(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})/.exec(text);
  if (!m) return null;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (m[1]!.length === 4) return { y: a, m: b, d: c }; // 2026-12-18 is always y-m-d
  if (order === "ymd") return null;
  const p = order === "mdy" ? { y: fullYear(c), m: a, d: b } : { y: fullYear(c), m: b, d: a };
  return p;
}

/** "Dec 18, 2026", "18 Dec 2026", "December 18 2026", "18-Dec-2026". */
function namedMonthDate(text: string): DateParts | null {
  let m = /^([A-Za-z]{3,9})\.?[\s-]+(\d{1,2}),?[\s-]+(\d{2,4})/.exec(text);
  if (m) {
    const month = MONTHS[m[1]!.slice(0, 4).toLowerCase()] ?? MONTHS[m[1]!.slice(0, 3).toLowerCase()];
    return month ? { y: fullYear(Number(m[3])), m: month, d: Number(m[2]) } : null;
  }
  m = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{2,4})/.exec(text);
  if (m) {
    const month = MONTHS[m[2]!.slice(0, 4).toLowerCase()] ?? MONTHS[m[2]!.slice(0, 3).toLowerCase()];
    return month ? { y: fullYear(Number(m[3])), m: month, d: Number(m[1]) } : null;
  }
  return null;
}

/** Time anywhere after the date: "2:14 PM", "14:14:05", "T14:14:05+08:00", "14:14Z". */
function parseTime(text: string): TimeParts | null {
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([AaPp][Mm])?\s*(Z|[+-]\d{2}:?\d{2})?/.exec(text);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const s = Number(m[3] ?? 0);
  const ampm = m[4]?.toLowerCase();
  if (ampm) {
    if (h < 1 || h > 12) return null;
    if (ampm === "am" && h === 12) h = 0;
    if (ampm === "pm" && h !== 12) h += 12;
  }
  if (h > 23 || min > 59 || s > 59) return null;
  let offsetMinutes: number | null = null;
  if (m[5]) {
    if (m[5] === "Z") offsetMinutes = 0;
    else {
      const sign = m[5].startsWith("-") ? -1 : 1;
      const digits = m[5].slice(1).replace(":", "");
      offsetMinutes = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2)));
    }
  }
  return { h, min, s, offsetMinutes };
}

/**
 * Parses a statement date (and optional separate time cell). Returns null when the text can't be read
 * as one real date in the given order.
 */
export function parseStatementDate(dateText: string, order: DateOrder, timeText?: string): Date | null {
  const text = dateText.trim();
  if (!text) return null;
  const date = numericDate(text, order) ?? namedMonthDate(text);
  if (!date || !validDate(date)) return null;

  const rest = timeText?.trim() ? timeText : text.replace(/^[^\sT]+[\sT]?/, "");
  const time = rest ? parseTime(rest) : null;
  // A time that is there but can't be read (25:00) makes the whole date unreadable, never midnight.
  if (!time && (timeText?.trim() || rest.includes(":"))) return null;

  const t = time ?? { h: 0, min: 0, s: 0, offsetMinutes: null };
  const offset = t.offsetMinutes ?? MANILA_OFFSET_MINUTES;
  const utcMs = Date.UTC(date.y, date.m - 1, date.d, t.h, t.min, t.s) - offset * 60_000;
  return new Date(utcMs);
}

/**
 * Works out the order of a numeric date column from sample cells. Returns "ambiguous" when every
 * sample reads both ways (e.g. all days ≤ 12): the seller then picks it in the mapping step.
 */
export function inferDateOrder(samples: string[]): DateOrder | "ambiguous" {
  let mdy = 0;
  let dmy = 0;
  let numeric = 0;
  for (const raw of samples) {
    const m = /^(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})/.exec(raw.trim());
    if (!m) continue;
    if (m[1]!.length === 4) return "ymd";
    numeric++;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > 12 && b <= 12) dmy++;
    if (b > 12 && a <= 12) mdy++;
  }
  if (numeric === 0) return "ymd"; // named months or ISO: the order doesn't matter
  if (mdy > 0 && dmy === 0) return "mdy";
  if (dmy > 0 && mdy === 0) return "dmy";
  return "ambiguous";
}
