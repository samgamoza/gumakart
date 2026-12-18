/**
 * Phase 36b — finding a shop's order numbers inside a statement line's memo or reference.
 *
 * GumaKart order numbers look like `SUN-0043` (shop prefix, dash, number). Buyers type them in every
 * way: "sun0043", "SUN 43", "Order #SUN-43". We match case-insensitively, ignore spaces, dashes and
 * leading zeros, and only for the prefixes this shop actually uses, so "ORDER 43" never becomes ORD-0043.
 */

/** Stable key for an order number: `SUN-0043` → `SUN#43`. Null when it isn't PREFIX-NUMBER shaped. */
export function orderNumberKey(orderNumber: string): string | null {
  const s = orderNumber.trim().toUpperCase();
  // "SUN-0043" / "SUN 43": the prefix is everything before the last separator.
  const separated = /^([A-Z0-9]+)[\s\-_#.:]+(\d+)$/.exec(s);
  if (separated) return `${separated[1]}#${Number(separated[2])}`;
  // "SUN0043": letters, then digits. A digits-only string has no prefix.
  const joined = /^([A-Z]+)(\d+)$/.exec(s);
  return joined ? `${joined[1]}#${Number(joined[2])}` : null;
}

/** The prefix part of an order number (`SUN-0043` → `SUN`), or null. */
export function orderNumberPrefix(orderNumber: string): string | null {
  const key = orderNumberKey(orderNumber);
  return key ? key.slice(0, key.indexOf("#")) : null;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Every order-number key found in `text` for the given prefixes, in order of appearance, without
 * duplicates. A prefix made only of digits must be followed by a separator ("123-43", not "12343"),
 * so long reference numbers are never read as order numbers.
 */
export function findOrderKeys(text: string | null | undefined, prefixes: Iterable<string>): string[] {
  if (!text) return [];
  const upper = text.toUpperCase();
  const found: Array<{ at: number; key: string }> = [];
  for (const raw of new Set([...prefixes].map((p) => p.toUpperCase()).filter(Boolean))) {
    const sep = /^\d+$/.test(raw) ? "[\\s\\-_#.:]+" : "[\\s\\-_#.:]*";
    const re = new RegExp(`(?<![A-Z0-9])${escapeRegex(raw)}${sep}(\\d{1,7})(?!\\d)`, "g");
    for (const m of upper.matchAll(re)) {
      found.push({ at: m.index ?? 0, key: `${raw}#${Number(m[1])}` });
    }
  }
  found.sort((a, b) => a.at - b.at);
  const keys: string[] = [];
  for (const f of found) if (!keys.includes(f.key)) keys.push(f.key);
  return keys;
}

/** A payment reference compared loosely: letters and digits only, upper case. */
export function matchableReference(ref: string | null | undefined): string | null {
  if (!ref) return null;
  const s = ref.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return s.length >= 6 ? s : null;
}
