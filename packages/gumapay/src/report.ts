/**
 * Phase 36d: the payment reconciliation report (pure). The host app passes plain facts about orders,
 * statement lines and COD parcels for one period; this file sorts each into one category and adds up
 * the totals. Every total is the sum of its rows, so the report can be checked by hand.
 */

import type { AccountKind } from "./accounts";

// ─── Orders paid (or to be paid) straight to the shop's own account ─────────

/**
 * - `gateway`: paid through PayMongo; nothing to check.
 * - `statement`: paid, and the statement lines confirmed on it cover the amount due.
 * - `by_hand`: paid, with no statement line confirmed on it (the seller checked it some other way).
 * - `partial`: statement lines cover part of the amount.
 * - `waiting`: not paid yet, but statement lines covering it were found and wait for the seller.
 * - `unpaid`: not paid, nothing found.
 * - `reversed`: a statement payment confirmed on it was later reversed.
 */
export type ReconOrderCategory = "gateway" | "statement" | "by_hand" | "partial" | "waiting" | "unpaid" | "reversed";
export const RECON_ORDER_CATEGORIES: readonly ReconOrderCategory[] = ["statement", "by_hand", "gateway", "waiting", "partial", "unpaid", "reversed"];

export interface ReconOrderFacts {
  orderId: string;
  orderNumber: string;
  accountKind: AccountKind | null;
  /** ISO time. Rows are kept as plain JSON so a saved report reads back unchanged. */
  createdAt: string;
  dueCentavos: number;
  paid: boolean;
  paidByGateway: boolean;
  /** Sum of statement allocations the seller confirmed on this order. */
  confirmedCentavos: number;
  /** Sum of statement allocations still waiting for the seller. */
  proposedCentavos: number;
  /** A confirmed statement payment on this order was reversed. */
  reversed: boolean;
  locationId: string | null;
  locationName: string | null;
  cashierId: string | null;
  cashierName: string | null;
}

export function categorizeOrder(o: ReconOrderFacts): ReconOrderCategory {
  if (o.reversed) return "reversed";
  if (o.paid) {
    if (o.paidByGateway) return "gateway";
    if (o.confirmedCentavos >= o.dueCentavos && o.confirmedCentavos > 0) return "statement";
    if (o.confirmedCentavos === 0) return "by_hand";
    return "partial";
  }
  const found = o.confirmedCentavos + o.proposedCentavos;
  if (found === 0) return "unpaid";
  if (found >= o.dueCentavos && o.proposedCentavos > 0) return "waiting";
  return "partial";
}

// ─── Incoming statement lines ───────────────────────────────────────────────

/**
 * Orders the seller should look at: money found but not confirmed, only part of it, or sent back. An order
 * with no payment yet is the buyer's move, so it isn't one. Every "To check" in the report uses this list.
 */
export const RECON_ORDER_TO_CHECK: readonly ReconOrderCategory[] = ["waiting", "partial", "reversed"];

export type ReconLineCategory = "matched" | "waiting" | "partial" | "review" | "unmatched" | "ignored" | "reversed";
export const RECON_LINE_CATEGORIES: readonly ReconLineCategory[] = ["matched", "waiting", "partial", "review", "unmatched", "ignored", "reversed"];

export type ReconLineStatus = "unmatched" | "proposed" | "partial" | "matched" | "ambiguous" | "ignored" | "reversed";

export interface ReconLineFacts {
  lineId: string;
  accountKind: AccountKind | null;
  occurredAt: string;
  amountCentavos: number;
  status: ReconLineStatus;
  providerReference: string | null;
  /** Order numbers the line is allocated to (confirmed or proposed). */
  orderNumbers: string[];
}

export function categorizeLine(l: ReconLineFacts): ReconLineCategory {
  switch (l.status) {
    case "matched":
      return "matched";
    case "proposed":
      return "waiting";
    case "partial":
      return "partial";
    case "ambiguous":
      return "review";
    case "ignored":
      return "ignored";
    case "reversed":
      return "reversed";
    default:
      return "unmatched";
  }
}

// ─── COD parcels ────────────────────────────────────────────────────────────

export type ReconCodCategory = "expected" | "remitted" | "short" | "overdue" | "not_due";
export const RECON_COD_CATEGORIES: readonly ReconCodCategory[] = ["remitted", "expected", "short", "overdue", "not_due"];

export interface ReconCodFacts {
  orderId: string;
  orderNumber: string;
  courier: string;
  waybill: string | null;
  deliveredAt: string;
  expectedCentavos: number;
  remittedCentavos: number | null;
  feesCentavos: number | null;
  status: ReconCodCategory;
  locationId: string | null;
  locationName: string | null;
}

// ─── The report ─────────────────────────────────────────────────────────────

export interface ReconBucket {
  count: number;
  centavos: number;
}

export interface ReconOrderRow extends ReconOrderFacts {
  category: ReconOrderCategory;
  foundCentavos: number;
}
export interface ReconLineRow extends ReconLineFacts {
  category: ReconLineCategory;
}
export interface ReconCodRow extends ReconCodFacts {
  shortCentavos: number;
}

export interface ReconTotals {
  orders: Record<ReconOrderCategory, ReconBucket> & { all: ReconBucket };
  lines: Record<ReconLineCategory, ReconBucket> & { all: ReconBucket };
  cod: Record<ReconCodCategory, ReconBucket> & {
    all: ReconBucket;
    remittedCentavos: number;
    feesCentavos: number;
    shortCentavos: number;
  };
}

export interface ReconGroup {
  /** null = online orders (no branch) or no cashier. */
  key: string | null;
  label: string;
  orders: Record<ReconOrderCategory, ReconBucket> & { all: ReconBucket };
}

export interface ReconciliationReport {
  period: { from: string; to: string };
  account: AccountKind | null;
  locationId: string | null;
  /** Sections left out on purpose (e.g. lines when a branch is picked), with the reason in plain words. */
  omitted: Array<{ section: "lines" | "cod"; reason: string }>;
  totals: ReconTotals;
  byBranch: ReconGroup[];
  byCashier: ReconGroup[];
  rows: { orders: ReconOrderRow[]; lines: ReconLineRow[]; cod: ReconCodRow[] };
}

function buckets<K extends string>(keys: readonly K[]): Record<K, ReconBucket> & { all: ReconBucket } {
  const out: Record<string, ReconBucket> = { all: { count: 0, centavos: 0 } };
  for (const k of keys) out[k] = { count: 0, centavos: 0 };
  return out as Record<K, ReconBucket> & { all: ReconBucket };
}

function add(b: ReconBucket, centavos: number): void {
  b.count += 1;
  b.centavos += centavos;
}

function group(rows: ReconOrderRow[], keyOf: (r: ReconOrderRow) => string | null, labelOf: (r: ReconOrderRow) => string): ReconGroup[] {
  const map = new Map<string | null, ReconGroup>();
  for (const r of rows) {
    const key = keyOf(r);
    let g = map.get(key);
    if (!g) {
      g = { key, label: labelOf(r), orders: buckets(RECON_ORDER_CATEGORIES) };
      map.set(key, g);
    }
    add(g.orders[r.category], r.dueCentavos);
    add(g.orders.all, r.dueCentavos);
  }
  // Named groups first (by label), the "no branch / no cashier" group last.
  return [...map.values()].sort((a, b) => (a.key === null ? 1 : b.key === null ? -1 : a.label.localeCompare(b.label)));
}

export function buildReconciliationReport(input: {
  period: { from: Date; to: Date };
  account: AccountKind | null;
  locationId: string | null;
  orders: ReconOrderFacts[];
  lines: ReconLineFacts[] | null;
  cod: ReconCodFacts[] | null;
  omitted?: ReconciliationReport["omitted"];
}): ReconciliationReport {
  const totals: ReconTotals = {
    orders: buckets(RECON_ORDER_CATEGORIES),
    lines: buckets(RECON_LINE_CATEGORIES),
    cod: { ...buckets(RECON_COD_CATEGORIES), remittedCentavos: 0, feesCentavos: 0, shortCentavos: 0 },
  };

  const orderRows: ReconOrderRow[] = input.orders.map((o) => ({ ...o, category: categorizeOrder(o), foundCentavos: o.confirmedCentavos + o.proposedCentavos }));
  for (const r of orderRows) {
    add(totals.orders[r.category], r.dueCentavos);
    add(totals.orders.all, r.dueCentavos);
  }

  const lineRows: ReconLineRow[] = (input.lines ?? []).map((l) => ({ ...l, category: categorizeLine(l) }));
  for (const r of lineRows) {
    add(totals.lines[r.category], r.amountCentavos);
    add(totals.lines.all, r.amountCentavos);
  }

  const codRows: ReconCodRow[] = (input.cod ?? []).map((c) => ({
    ...c,
    shortCentavos: c.status === "short" ? Math.max(0, c.expectedCentavos - (c.remittedCentavos ?? 0)) : 0,
  }));
  for (const r of codRows) {
    add(totals.cod[r.status], r.expectedCentavos);
    add(totals.cod.all, r.expectedCentavos);
    totals.cod.remittedCentavos += r.remittedCentavos ?? 0;
    totals.cod.feesCentavos += r.feesCentavos ?? 0;
    totals.cod.shortCentavos += r.shortCentavos;
  }

  return {
    period: { from: input.period.from.toISOString(), to: input.period.to.toISOString() },
    account: input.account,
    locationId: input.locationId,
    omitted: input.omitted ?? [],
    totals,
    byBranch: group(orderRows, (r) => r.locationId, (r) => r.locationName ?? (r.locationId ? "Branch" : "Online and chat")),
    byCashier: group(
      orderRows.filter((r) => r.cashierId !== null),
      (r) => r.cashierId,
      (r) => r.cashierName ?? "Cashier"
    ),
    rows: { orders: orderRows, lines: lineRows, cod: codRows },
  };
}

// ─── Words and CSV ──────────────────────────────────────────────────────────

export const RECON_ORDER_LABELS: Record<ReconOrderCategory, string> = {
  statement: "Confirmed from a statement",
  by_hand: "Confirmed by hand (no statement line)",
  gateway: "Paid through PayMongo",
  waiting: "Found, waiting for you to confirm",
  partial: "Part paid",
  unpaid: "Not paid yet",
  reversed: "Payment reversed",
};

export const RECON_LINE_LABELS: Record<ReconLineCategory, string> = {
  matched: "Confirmed on an order",
  waiting: "Matched, waiting for you",
  partial: "Part of an order",
  review: "Needs your eye",
  unmatched: "No order found",
  ignored: "Hidden by you",
  reversed: "Reversed",
};

export const RECON_COD_LABELS: Record<ReconCodCategory, string> = {
  remitted: "Remitted",
  expected: "Waiting for remittance",
  short: "Short",
  overdue: "Overdue",
  not_due: "Not delivered (nothing due)",
};

/** Excel and Sheets run a cell that starts with = + - @ as a formula: prefix those text cells. */
function textCell(v: string | null | undefined): string {
  const s = v ?? "";
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function money(centavos: number | null | undefined): string {
  if (centavos === null || centavos === undefined) return "";
  return (centavos / 100).toFixed(2);
}

/** YYYY-MM-DD in Manila time. */
function manilaDay(iso: string): string {
  const d = new Date(iso);
  return new Date(d.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * One CSV with a `section` column: a totals block, then one row per order, statement line and COD
 * parcel. Amounts are plain numbers in pesos (1250.00) so spreadsheets can add them up.
 */
export function reconciliationCsv(report: ReconciliationReport): string {
  const header = ["section", "status", "order_number", "date", "account", "amount", "found_or_remitted", "fees", "branch", "cashier", "courier", "waybill", "reference"];
  const out: string[][] = [header];
  const t = report.totals;
  for (const k of RECON_ORDER_CATEGORIES) out.push(["total_orders", RECON_ORDER_LABELS[k], String(t.orders[k].count), "", "", money(t.orders[k].centavos), "", "", "", "", "", "", ""]);
  for (const k of RECON_LINE_CATEGORIES) out.push(["total_lines", RECON_LINE_LABELS[k], String(t.lines[k].count), "", "", money(t.lines[k].centavos), "", "", "", "", "", "", ""]);
  for (const k of RECON_COD_CATEGORIES) out.push(["total_cod", RECON_COD_LABELS[k], String(t.cod[k].count), "", "", money(t.cod[k].centavos), "", "", "", "", "", "", ""]);
  for (const r of report.rows.orders) {
    out.push(["order", RECON_ORDER_LABELS[r.category], r.orderNumber, manilaDay(r.createdAt), r.accountKind ?? "", money(r.dueCentavos), money(r.foundCentavos), "", r.locationName ?? "", r.cashierName ?? "", "", "", ""]);
  }
  for (const r of report.rows.lines) {
    out.push(["statement_line", RECON_LINE_LABELS[r.category], r.orderNumbers.join(" "), manilaDay(r.occurredAt), r.accountKind ?? "", money(r.amountCentavos), "", "", "", "", "", "", r.providerReference ?? ""]);
  }
  for (const r of report.rows.cod) {
    out.push(["cod_parcel", RECON_COD_LABELS[r.status], r.orderNumber, manilaDay(r.deliveredAt), "cod", money(r.expectedCentavos), money(r.remittedCentavos), money(r.feesCentavos), r.locationName ?? "", "", r.courier, r.waybill ?? "", ""]);
  }

  return out.map((row) => row.map((cell) => textCell(cell)).join(",")).join("\r\n") + "\r\n";
}
