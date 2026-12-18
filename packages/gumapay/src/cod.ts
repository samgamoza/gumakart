/**
 * Phase 36c — COD remittance reconciliation (docs/PHASE-36-GUMAPAY-SPEC.md).
 *
 * A delivered cash-on-delivery order is `paid` in GumaKart, but the cash sits with the courier until
 * they remit it, minus their fees. This file reads a courier's remittance report and decides, for each
 * delivered COD parcel, whether the money came back: expected, remitted, short, overdue or not due.
 *
 * Pure and deterministic: the same orders and remittance lines always give the same answer. It never
 * decides anything about an order's payment state; that stays as it is (decision D3).
 */
import { parseAmount, type AmountStyle } from "./money";
import { findOrderKeys, orderNumberKey } from "./match/order-ref";
import { inferDateOrder, parseStatementDate, type DateOrder } from "./statements/dates";
import type { StatementTable } from "./statements/normalize";

// ─── Couriers and windows ───────────────────────────────────────────────────

/** Days a courier has to remit after delivery before a parcel counts as overdue. */
export const DEFAULT_COD_WINDOW_DAYS = 7;

/**
 * Per-courier windows. All 7 days for now; the spec's per-courier setting can override these later.
 * Keys are GumaKart courier codes (types/couriers.ts) plus the rider services.
 */
export const COD_WINDOW_DAYS: Readonly<Record<string, number>> = {};

export function codWindowDays(courier: string | null | undefined): number {
  return (courier && COD_WINDOW_DAYS[courier]) || DEFAULT_COD_WINDOW_DAYS;
}

export function codDueBy(deliveredAt: Date, windowDays: number): Date {
  return new Date(deliveredAt.getTime() + windowDays * 86_400_000);
}

/** Waybills are compared without spaces or dashes, in capitals (GumaKart's Phase 24 rule). */
export function normalizeCodWaybill(raw: string | null | undefined): string | null {
  const w = (raw ?? "").replace(/[\s\-]+/g, "").toUpperCase();
  return /^[A-Z0-9]{6,40}$/.test(w) ? w : null;
}

// ─── Reading a remittance report ────────────────────────────────────────────

/**
 * Which column holds what, by header text. The waybill is required. Amounts: the COD amount the courier
 * collected, or (when the report has no such column) the net remitted plus the fees.
 */
export interface RemittanceColumnMap {
  waybill: string;
  /** What the courier collected from the buyer (gross). */
  codAmount?: string;
  fees?: string;
  /** What the courier paid the seller for this parcel. */
  net?: string;
  /** When the courier remitted (or settled) this parcel. */
  date?: string;
  /** Seller reference or item description: may hold the order number. */
  reference?: string;
  dateOrder?: DateOrder;
  amountStyle: AmountStyle;
}

export type RemittanceMapProblem = "missing_waybill" | "missing_cod_amount" | "missing_date_order" | "unknown_column";

type RemittanceField = "waybill" | "codAmount" | "fees" | "net" | "date" | "reference";
const REMITTANCE_FIELDS: RemittanceField[] = ["waybill", "codAmount", "fees", "net", "date", "reference"];

export function checkRemittanceMap(map: Partial<RemittanceColumnMap>, headers: string[]): RemittanceMapProblem[] {
  const problems: RemittanceMapProblem[] = [];
  if (!map.waybill) problems.push("missing_waybill");
  // Without the gross amount, fees can only be told apart from a short remittance if both net and fees are there.
  if (!map.codAmount && !(map.net && map.fees)) problems.push("missing_cod_amount");
  if (map.date && !map.dateOrder) problems.push("missing_date_order");
  if (REMITTANCE_FIELDS.some((f) => map[f] && !headers.includes(map[f]!))) problems.push("unknown_column");
  return problems;
}

const REMITTANCE_HINTS: Array<[RemittanceField, RegExp]> = [
  ["waybill", /waybill|tracking|awb|airway|consignment|parcel (no|number|id)|^pno$/],
  ["fees", /fee|charge|commission|deduction|shipping/],
  ["net", /net|remit(ted)? amount|payout|amount (paid|remitted)|settle/],
  ["codAmount", /cod|collect|gross|amount/],
  ["date", /date|remit|settle|paid on|delivered/],
  ["reference", /reference|ref|order|item|description|remarks|note/],
];

/** A best guess from the headers. The seller confirms or fixes it before anything is saved. */
export function suggestRemittanceMap(table: StatementTable): Partial<RemittanceColumnMap> {
  const map: Partial<RemittanceColumnMap> = {};
  const used = new Set<string>();
  for (const [field, re] of REMITTANCE_HINTS) {
    const header = table.headers.find((h) => !used.has(h) && re.test(h.trim().toLowerCase()));
    if (header) {
      map[field] = header;
      used.add(header);
    }
  }
  if (map.date) {
    const idx = table.headers.indexOf(map.date);
    const order = inferDateOrder(table.rows.slice(0, 50).map((r) => r[idx] ?? ""));
    if (order !== "ambiguous") map.dateOrder = order;
  }
  map.amountStyle = "auto";
  return map;
}

/** Spec 36c: a remittance report up to this many parcels is read in the request. */
export const MAX_REMITTANCE_ROWS = 5000;

export interface RemittanceLine {
  /** 1-based row in the file (header = row 1). */
  row: number;
  waybill: string;
  collectedCentavos: number;
  feesCentavos: number;
  netCentavos: number;
  remittedAt: Date | null;
  reference: string | null;
}

export type RemittanceSkipReason = "bad_waybill" | "bad_amount" | "bad_date" | "duplicate_in_file";

export type NormalizeRemittanceOutcome =
  | { ok: true; lines: RemittanceLine[]; rowsRead: number; skipped: Array<{ row: number; reason: RemittanceSkipReason }>; periodStart: Date | null; periodEnd: Date | null }
  | { ok: false; problem: RemittanceMapProblem | "too_many_rows" };

function cell(row: string[], headers: string[], header: string | undefined): string {
  if (!header) return "";
  const idx = headers.indexOf(header);
  return idx >= 0 ? (row[idx] ?? "").trim() : "";
}

/** An amount cell as centavos. Blank = null; unreadable = NaN. Signs are dropped (fees are often shown as −45). */
function amountCell(row: string[], headers: string[], header: string | undefined, style: AmountStyle): number | null {
  const raw = cell(row, headers, header);
  if (!raw) return null;
  const parsed = parseAmount(raw, style);
  return parsed ? parsed.centavos : Number.NaN;
}

/**
 * Reads a mapped remittance report into parcel lines. Unreadable rows are skipped with a reason, never
 * guessed. A waybill that appears twice in one file keeps its first row (the second is a duplicate).
 */
export function normalizeRemittance(input: { table: StatementTable; map: RemittanceColumnMap }): NormalizeRemittanceOutcome {
  const { table, map } = input;
  const problems = checkRemittanceMap(map, table.headers);
  if (problems.length > 0) return { ok: false, problem: problems[0]! };
  if (table.rows.length > MAX_REMITTANCE_ROWS) return { ok: false, problem: "too_many_rows" };

  const lines: RemittanceLine[] = [];
  const skipped: Array<{ row: number; reason: RemittanceSkipReason }> = [];
  const seen = new Set<string>();

  table.rows.forEach((row, i) => {
    const rowNumber = i + 2;
    const waybill = normalizeCodWaybill(cell(row, table.headers, map.waybill));
    if (!waybill) {
      skipped.push({ row: rowNumber, reason: "bad_waybill" });
      return;
    }
    const gross = amountCell(row, table.headers, map.codAmount, map.amountStyle);
    const fees = amountCell(row, table.headers, map.fees, map.amountStyle);
    const net = amountCell(row, table.headers, map.net, map.amountStyle);
    if ([gross, fees, net].some((v) => v !== null && Number.isNaN(v))) {
      skipped.push({ row: rowNumber, reason: "bad_amount" });
      return;
    }
    let collected: number;
    let feesC: number;
    if (gross !== null) {
      collected = gross;
      feesC = fees ?? (net !== null ? Math.max(gross - net, 0) : 0);
    } else if (net !== null && fees !== null) {
      collected = net + fees;
      feesC = fees;
    } else {
      skipped.push({ row: rowNumber, reason: "bad_amount" });
      return;
    }
    if (collected <= 0) {
      skipped.push({ row: rowNumber, reason: "bad_amount" });
      return;
    }
    let remittedAt: Date | null = null;
    if (map.date) {
      const text = cell(row, table.headers, map.date);
      if (text) {
        remittedAt = parseStatementDate(text, map.dateOrder!);
        if (!remittedAt) {
          skipped.push({ row: rowNumber, reason: "bad_date" });
          return;
        }
      }
    }
    if (seen.has(waybill)) {
      skipped.push({ row: rowNumber, reason: "duplicate_in_file" });
      return;
    }
    seen.add(waybill);
    lines.push({
      row: rowNumber,
      waybill,
      collectedCentavos: collected,
      feesCentavos: feesC,
      netCentavos: net ?? Math.max(collected - feesC, 0),
      remittedAt,
      reference: cell(row, table.headers, map.reference).slice(0, 200) || null,
    });
  });

  const times = lines.map((l) => l.remittedAt?.getTime()).filter((t): t is number => t !== undefined);
  return {
    ok: true,
    lines,
    rowsRead: table.rows.length,
    skipped,
    periodStart: times.length ? new Date(Math.min(...times)) : null,
    periodEnd: times.length ? new Date(Math.max(...times)) : null,
  };
}

// ─── The rules ──────────────────────────────────────────────────────────────

export type CodStatus = "expected" | "remitted" | "short" | "overdue" | "not_due";
export type CodSource = "file" | "seller" | "connector";
/** matched = tied to a delivered parcel; unknown = no order found; not_due = for a parcel that wasn't delivered. */
export type CodLineStatus = "matched" | "unknown" | "not_due" | "dismissed";

export interface CodExpectationFacts {
  orderId: string;
  orderNumber: string;
  waybill: string | null;
  expectedCentavos: number;
  dueBy: Date;
  /** delivered = the courier has the buyer's cash; not_delivered = failed, returned, cancelled or refunded. */
  delivery: "delivered" | "not_delivered";
  status: CodStatus;
  source: CodSource | null;
  /** The seller ticked "Cash received" (own rider, walk-in). */
  sellerReceived: boolean;
}

export interface CodLineFacts {
  id: string;
  waybill: string;
  reference: string | null;
  collectedCentavos: number;
  feesCentavos: number;
  status: CodLineStatus;
  /** Lines are taken in this order (older first), so the first line for a parcel wins. */
  createdAt: Date;
}

export interface CodExpectationOutcome {
  orderId: string;
  status: CodStatus;
  remittedCentavos: number | null;
  feesCentavos: number | null;
  remittanceLineId: string | null;
  source: CodSource | null;
  /** True only on the run where the parcel first passes its window: drives "overdue exactly once". */
  becameOverdue: boolean;
}

export interface CodLineOutcome {
  lineId: string;
  status: CodLineStatus;
  orderId: string | null;
}

export interface CodPlan {
  expectations: CodExpectationOutcome[];
  lines: CodLineOutcome[];
}

/**
 * Decides every parcel's status from scratch (spec 36c rules table):
 *
 * | Fact | Status |
 * |---|---|
 * | Delivered, no remittance line, within the window | expected |
 * | Line with the parcel's waybill (or order number), collected ≥ COD amount | remitted (fees shown, never short) |
 * | Collected < COD amount | short |
 * | Past the window, no line | overdue |
 * | Line that matches no parcel | unknown (review) |
 * | Same waybill in two files | the second is never saved (unique index), so it can't count twice |
 * | Parcel failed or returned | not_due; a line for it goes to review |
 *
 * A seller's "Cash received" counts as remitted until a courier line says otherwise.
 */
export function reconcileCod(input: { expectations: CodExpectationFacts[]; lines: CodLineFacts[]; orderPrefixes: Iterable<string>; now: Date }): CodPlan {
  const byWaybill = new Map<string, CodExpectationFacts>();
  const byOrderKey = new Map<string, CodExpectationFacts>();
  for (const e of input.expectations) {
    if (e.waybill) byWaybill.set(e.waybill, e);
    const key = orderNumberKey(e.orderNumber);
    if (key) byOrderKey.set(key, e);
  }
  const prefixes = [...new Set(input.orderPrefixes)];

  const lineFor = new Map<string, CodLineFacts>();
  const lines: CodLineOutcome[] = [];
  const ordered = [...input.lines].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  for (const line of ordered) {
    if (line.status === "dismissed") {
      lines.push({ lineId: line.id, status: "dismissed", orderId: null });
      continue;
    }
    let target = byWaybill.get(line.waybill) ?? null;
    if (!target) {
      const keys = findOrderKeys(line.reference, prefixes);
      // Only an unambiguous order number links a line: "SUN-43 / SUN-44" stays unknown.
      if (keys.length === 1) target = byOrderKey.get(keys[0]!) ?? null;
    }
    if (!target || lineFor.has(target.orderId)) {
      lines.push({ lineId: line.id, status: "unknown", orderId: null });
      continue;
    }
    lineFor.set(target.orderId, line);
    lines.push({ lineId: line.id, status: target.delivery === "delivered" ? "matched" : "not_due", orderId: target.orderId });
  }

  const now = input.now.getTime();
  const expectations = input.expectations.map((e): CodExpectationOutcome => {
    const line = lineFor.get(e.orderId) ?? null;
    if (e.delivery === "not_delivered") {
      return { orderId: e.orderId, status: "not_due", remittedCentavos: null, feesCentavos: null, remittanceLineId: null, source: null, becameOverdue: false };
    }
    if (line) {
      return {
        orderId: e.orderId,
        status: line.collectedCentavos >= e.expectedCentavos ? "remitted" : "short",
        remittedCentavos: line.collectedCentavos,
        feesCentavos: line.feesCentavos,
        remittanceLineId: line.id,
        source: "file",
        becameOverdue: false,
      };
    }
    if (e.sellerReceived) {
      return { orderId: e.orderId, status: "remitted", remittedCentavos: e.expectedCentavos, feesCentavos: 0, remittanceLineId: null, source: "seller", becameOverdue: false };
    }
    const overdue = now > e.dueBy.getTime();
    return {
      orderId: e.orderId,
      status: overdue ? "overdue" : "expected",
      remittedCentavos: null,
      feesCentavos: null,
      remittanceLineId: null,
      source: null,
      becameOverdue: overdue && e.status !== "overdue",
    };
  });

  return { expectations, lines };
}

/** Short amount for a parcel (0 when remitted in full). Fees never count. */
export function codShortCentavos(expectedCentavos: number, collectedCentavos: number | null): number {
  return collectedCentavos === null ? 0 : Math.max(expectedCentavos - collectedCentavos, 0);
}
