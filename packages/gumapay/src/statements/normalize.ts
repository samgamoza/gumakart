import { parseCsv } from "../csv";
import { parseAmount, type ParsedAmount } from "../money";
import { inferDateOrder, parseStatementDate } from "./dates";
import type { ColumnMap, Direction, NormalizeResult, NormalizedTxn, SkippedRow } from "./types";

/** Spec 36a: files up to this many data rows are imported in the request. */
export const MAX_STATEMENT_ROWS = 5000;

export interface StatementTable {
  headers: string[];
  rows: string[][];
}

/** Reads CSV text into a header row and data rows. Returns null when there is no header and data. */
export function readStatement(text: string): StatementTable | null {
  const all = parseCsv(text);
  // Some exports put a title or account block above the table: use the first row with 3+ filled cells
  // that is followed by a row of the same width.
  for (let i = 0; i < Math.min(all.length - 1, 15); i++) {
    const row = all[i]!;
    const filled = row.filter((c) => c !== "").length;
    if (filled >= 3 && all[i + 1]!.length >= Math.min(row.length, 3)) {
      const headers = row.map((h, idx) => h || `Column ${idx + 1}`);
      return { headers, rows: all.slice(i + 1) };
    }
  }
  return null;
}

// ─── Column-map suggestion ──────────────────────────────────────────────────

type MapField = Exclude<keyof ColumnMap, "dateOrder" | "amountStyle">;

/** Checked in this order; each header is used for one field only. */
const HEADER_HINTS: Array<[MapField, RegExp]> = [
  ["balance", /balance/],
  ["time", /^time$|^transaction time$|^txn time$/],
  ["date", /date|^posted$|^value$/],
  ["credit", /credit|deposit|money in|cash in|amount in|inflow|received/],
  ["debit", /debit|withdraw|money out|cash out|amount out|outflow|sent/],
  ["direction", /^(type|dr\/cr|cr\/dr|direction|transaction type|txn type)$/],
  ["reference", /ref|transaction id|trans(action)? no|txn id|receipt/],
  ["amount", /amount|amt/],
  ["counterpartyAccount", /account (no|number)|mobile|phone|sender number|from number/],
  ["name", /name|sender|from|payer/],
  ["description", /description|details|particulars|remarks|message|note|narration|memo/],
];

/**
 * A best guess from the header names and a few rows. The seller confirms or fixes it in the mapping
 * step; nothing is imported on a guess alone.
 */
export function suggestColumnMap(table: StatementTable): Partial<ColumnMap> {
  const map: Partial<ColumnMap> = {};
  const used = new Set<string>();
  for (const [field, re] of HEADER_HINTS) {
    if (map[field]) continue;
    const header = table.headers.find((h) => !used.has(h) && re.test(h.trim().toLowerCase()));
    if (header) {
      map[field] = header;
      used.add(header);
    }
  }
  if (map.credit && map.debit) delete map.amount;
  if (map.date) {
    const idx = table.headers.indexOf(map.date);
    const order = inferDateOrder(table.rows.slice(0, 50).map((r) => r[idx] ?? ""));
    if (order !== "ambiguous") map.dateOrder = order;
  }
  map.amountStyle = "auto";
  return map;
}

export type ColumnMapProblem =
  | "missing_date"
  | "missing_amount"
  | "missing_date_order"
  | "unknown_column";

/** Checks a map against the file's headers before importing. */
export function checkColumnMap(map: Partial<ColumnMap>, headers: string[]): ColumnMapProblem[] {
  const problems: ColumnMapProblem[] = [];
  if (!map.date) problems.push("missing_date");
  if (!map.amount && !map.credit && !map.debit) problems.push("missing_amount");
  if (!map.dateOrder) problems.push("missing_date_order");
  const fields: MapField[] = ["date", "time", "amount", "credit", "debit", "direction", "reference", "description", "name", "counterpartyAccount", "balance"];
  if (fields.some((f) => map[f] && !headers.includes(map[f]!))) problems.push("unknown_column");
  return problems;
}

// ─── Normalising ────────────────────────────────────────────────────────────

const IN_WORDS = /^(cr|credit|in|received|receive|cash ?in|deposit|incoming|money in|\+)/i;
const OUT_WORDS = /^(dr|debit|out|sent|send|cash ?out|withdraw|outgoing|money out|payment|transfer out|-)/i;
/** An outgoing line we keep: it may undo a payment that came in. */
const REVERSAL_WORDS = /revers|refund|chargeback|returned|cancel/i;

/** Letters and digits only, upper case. */
export function normalizeReference(raw: string | null | undefined): string | null {
  const cleaned = (raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 64);
  return cleaned || null;
}

/**
 * A value is used as the line's unique provider reference only when it looks like a transaction id
 * (6+ characters, 4+ digits). Words like "INSTAPAY" stay in the memo, so they can't make two
 * different payments look like duplicates.
 */
export function looksLikeTransactionId(ref: string): boolean {
  return ref.length >= 6 && (ref.match(/\d/g)?.length ?? 0) >= 4;
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function cell(row: string[], headers: string[], header: string | undefined): string {
  if (!header) return "";
  const idx = headers.indexOf(header);
  return idx >= 0 ? (row[idx] ?? "").trim() : "";
}

function last4(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : null;
}

type AmountRead =
  | { ok: true; direction: Direction; centavos: number }
  | { ok: false; reason: "bad_amount" | "zero_amount" | "no_direction" };

function readAmount(row: string[], headers: string[], map: ColumnMap): AmountRead {
  if (map.credit || map.debit) {
    const credit = map.credit ? cell(row, headers, map.credit) : "";
    const debit = map.debit ? cell(row, headers, map.debit) : "";
    const c = credit ? parseAmount(credit, map.amountStyle) : null;
    const d = debit ? parseAmount(debit, map.amountStyle) : null;
    if ((credit && !c) || (debit && !d)) return { ok: false, reason: "bad_amount" };
    if (c && c.centavos > 0) return { ok: true, direction: "in", centavos: c.centavos };
    if (d && d.centavos > 0) return { ok: true, direction: "out", centavos: d.centavos };
    if (!c && !d) return { ok: false, reason: "bad_amount" };
    return { ok: false, reason: "zero_amount" };
  }
  const raw = cell(row, headers, map.amount);
  const parsed: ParsedAmount | null = raw ? parseAmount(raw, map.amountStyle) : null;
  if (!parsed) return { ok: false, reason: "bad_amount" };
  if (parsed.centavos === 0) return { ok: false, reason: "zero_amount" };
  if (map.direction) {
    const word = cell(row, headers, map.direction);
    if (IN_WORDS.test(word)) return { ok: true, direction: "in", centavos: parsed.centavos };
    if (OUT_WORDS.test(word)) return { ok: true, direction: "out", centavos: parsed.centavos };
    return { ok: false, reason: "no_direction" };
  }
  return { ok: true, direction: parsed.negative ? "out" : "in", centavos: parsed.centavos };
}

export interface NormalizeInput {
  table: StatementTable;
  map: ColumnMap;
  accountKey: string;
  /** References of incoming lines already saved for this account (to spot reversals across files). */
  knownInboundReferences?: ReadonlySet<string>;
}

export type NormalizeOutcome =
  | ({ ok: true } & NormalizeResult)
  | { ok: false; problem: "too_many_rows" | "cannot_tell_direction" | ColumnMapProblem };

/**
 * Turns a mapped statement into lines to save.
 *
 * - Incoming credits are kept. Outgoing lines are dropped (Data Privacy Act: data minimisation)
 *   unless they look like a reversal or refund of an incoming payment.
 * - Rows that can't be read are skipped with a reason, never guessed.
 * - Each line gets a content hash plus its occurrence number among identical lines in the file, so a
 *   re-upload or an overlapping file never saves a line twice, and two genuinely identical payments in
 *   one file are both kept.
 */
export async function normalizeStatement(input: NormalizeInput): Promise<NormalizeOutcome> {
  const { table, map, accountKey } = input;
  const mapProblems = checkColumnMap(map, table.headers);
  if (mapProblems.length > 0) return { ok: false, problem: mapProblems[0]! };
  if (table.rows.length > MAX_STATEMENT_ROWS) return { ok: false, problem: "too_many_rows" };

  // A single unsigned amount column with no direction column can't separate money in from money out.
  if (map.amount && !map.credit && !map.debit && !map.direction) {
    const anyNegative = table.rows.some((row) => parseAmount(cell(row, table.headers, map.amount), map.amountStyle)?.negative);
    if (!anyNegative) return { ok: false, problem: "cannot_tell_direction" };
  }

  type Draft = Omit<NormalizedTxn, "lineHash"> & { base: string; rawRef: string | null };
  const drafts: Draft[] = [];
  const skipped: SkippedRow[] = [];

  table.rows.forEach((row, i) => {
    const rowNumber = i + 2;
    const occurredAt = parseStatementDate(cell(row, table.headers, map.date), map.dateOrder, map.time ? cell(row, table.headers, map.time) : undefined);
    if (!occurredAt) {
      skipped.push({ row: rowNumber, reason: "bad_date" });
      return;
    }
    const amount = readAmount(row, table.headers, map);
    if (!amount.ok) {
      skipped.push({ row: rowNumber, reason: amount.reason });
      return;
    }
    const refText = normalizeReference(cell(row, table.headers, map.reference));
    const providerReference = refText && looksLikeTransactionId(refText) ? refText : null;
    const description = cell(row, table.headers, map.description);
    const memoParts = [description, refText && !providerReference ? refText : ""].filter(Boolean);
    const memo = memoParts.join(" · ").slice(0, 500) || null;
    const name = cell(row, table.headers, map.name).slice(0, 120) || null;
    const balance = cell(row, table.headers, map.balance);
    const base = [accountKey, occurredAt.toISOString(), amount.direction, amount.centavos, refText ?? "", description.toLowerCase(), balance].join("|");
    drafts.push({
      direction: amount.direction,
      amountCentavos: amount.centavos,
      occurredAt,
      providerReference,
      memo,
      counterpartyName: name,
      counterpartyLast4: last4(cell(row, table.headers, map.counterpartyAccount)),
      row: rowNumber,
      base,
      rawRef: providerReference,
    });
  });

  const inboundRefs = new Set(input.knownInboundReferences ?? []);
  for (const d of drafts) if (d.direction === "in" && d.rawRef) inboundRefs.add(d.rawRef);

  const occurrences = new Map<string, number>();
  const lines: NormalizedTxn[] = [];
  let outgoingDropped = 0;
  for (const d of drafts) {
    if (d.direction === "out") {
      const reversesKnown = d.rawRef !== null && inboundRefs.has(d.rawRef);
      if (!reversesKnown && !REVERSAL_WORDS.test(d.memo ?? "")) {
        outgoingDropped++;
        continue;
      }
    }
    const n = (occurrences.get(d.base) ?? 0) + 1;
    occurrences.set(d.base, n);
    const { base, rawRef: _rawRef, ...line } = d;
    lines.push({ ...line, lineHash: await sha256Hex(`${base}#${n}`) });
  }

  const times = lines.map((l) => l.occurredAt.getTime());
  return {
    ok: true,
    lines,
    rowsRead: table.rows.length,
    outgoingDropped,
    skipped,
    periodStart: times.length ? new Date(Math.min(...times)) : null,
    periodEnd: times.length ? new Date(Math.max(...times)) : null,
  };
}
