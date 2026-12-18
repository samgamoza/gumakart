import { and, desc, eq, gte, inArray, or } from "drizzle-orm";
import { decimalToCentavos } from "@gumakart/gumapay";
import { getDb } from "../client";
import { gumapayPaymentMatches, gumapayTransactions, orders, type GumapayMatchRule } from "../schema/index";

/**
 * Phase 36b (docs/PHASE-36-GUMAPAY-SPEC.md): what the seller sees of statement matching. Read-only.
 */

/** Unmatched incoming payments stay listed this long, then only in reports. */
const UNMATCHED_LIST_DAYS = 30;

export interface ReviewLine {
  id: string;
  accountKey: string;
  direction: "in" | "out";
  amountCentavos: number;
  occurredAt: string;
  reference: string | null;
  memo: string | null;
  counterpartyName: string | null;
  status: string;
  reviewReason: string | null;
  rule: GumapayMatchRule | null;
}

export interface ReviewOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  dueCentavos: number;
  paymentState: string;
  createdAt: string;
}

export interface PaymentReview {
  /** Orders whose payment was found and adds up: ready for Confirm (all). */
  ready: Array<{ order: ReviewOrder; lines: ReviewLine[]; receivedCentavos: number }>;
  /** Orders with part of the money found. */
  partial: Array<{ order: ReviewOrder; lines: ReviewLine[]; receivedCentavos: number }>;
  /** Lines the seller has to look at, with the orders they could be for. */
  review: Array<{ line: ReviewLine; candidates: ReviewOrder[] }>;
  /** Incoming payments with no order found (last 30 days). */
  unmatched: ReviewLine[];
  /** Paid orders whose payment was later reversed. */
  reversedPaid: Array<{ order: ReviewOrder; line: ReviewLine }>;
}

type LineRow = typeof gumapayTransactions.$inferSelect;
type OrderRow = { id: string; orderNumber: string; guestName: string | null; total: string; giftCardAmount: string | null; paymentState: string | null; createdAt: Date };

function toReviewLine(r: LineRow, rule: GumapayMatchRule | null = null): ReviewLine {
  return {
    id: r.id,
    accountKey: r.accountKey,
    direction: r.direction,
    amountCentavos: decimalToCentavos(r.amount),
    occurredAt: r.occurredAt.toISOString(),
    reference: r.providerReference,
    memo: r.memo,
    counterpartyName: r.counterpartyName,
    status: r.status,
    reviewReason: r.reviewReason,
    rule,
  };
}

function toReviewOrder(o: OrderRow): ReviewOrder {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    customerName: o.guestName ?? "Customer",
    dueCentavos: Math.max(0, decimalToCentavos(o.total) - decimalToCentavos(o.giftCardAmount ?? "0")),
    paymentState: o.paymentState ?? "unpaid",
    createdAt: o.createdAt.toISOString(),
  };
}

export async function listPaymentReview(tenantId: string, now = new Date()): Promise<PaymentReview> {
  const db = getDb();
  const lines = await db
    .select()
    .from(gumapayTransactions)
    .where(
      and(
        eq(gumapayTransactions.tenantId, tenantId),
        or(
          inArray(gumapayTransactions.status, ["proposed", "partial", "ambiguous"]),
          and(
            eq(gumapayTransactions.status, "unmatched"),
            eq(gumapayTransactions.direction, "in"),
            gte(gumapayTransactions.occurredAt, new Date(now.getTime() - UNMATCHED_LIST_DAYS * 86_400_000))
          ),
          eq(gumapayTransactions.status, "reversed")
        )
      )
    )
    .orderBy(desc(gumapayTransactions.occurredAt))
    .limit(500);

  const lineIds = lines.map((l) => l.id);
  const matches = lineIds.length
    ? await db
        .select()
        .from(gumapayPaymentMatches)
        .where(
          and(
            eq(gumapayPaymentMatches.tenantId, tenantId),
            inArray(gumapayPaymentMatches.transactionId, lineIds),
            inArray(gumapayPaymentMatches.outcome, ["proposed", "reversed"])
          )
        )
    : [];

  const orderIds = new Set<string>();
  for (const m of matches) orderIds.add(m.orderId);
  for (const l of lines) for (const id of l.reviewOrderIds ?? []) orderIds.add(id);
  const orderRows: OrderRow[] = orderIds.size
    ? await db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          guestName: orders.guestName,
          total: orders.total,
          giftCardAmount: orders.giftCardAmount,
          paymentState: orders.paymentState,
          createdAt: orders.createdAt,
        })
        .from(orders)
        .where(and(eq(orders.tenantId, tenantId), inArray(orders.id, [...orderIds])))
    : [];
  const orderById = new Map(orderRows.map((o) => [o.id, toReviewOrder(o)]));
  const lineById = new Map(lines.map((l) => [l.id, l]));

  const review: PaymentReview = { ready: [], partial: [], review: [], unmatched: [], reversedPaid: [] };
  const byOrder = new Map<string, { lines: ReviewLine[]; partial: boolean }>();
  for (const m of matches) {
    const line = lineById.get(m.transactionId);
    if (!line) continue;
    if (m.outcome === "reversed") {
      const order = orderById.get(m.orderId);
      if (order && order.paymentState === "paid") review.reversedPaid.push({ order, line: toReviewLine(line, m.rule) });
      continue;
    }
    const entry = byOrder.get(m.orderId) ?? { lines: [], partial: false };
    entry.lines.push(toReviewLine(line, m.rule));
    if (line.status === "partial") entry.partial = true;
    byOrder.set(m.orderId, entry);
  }
  for (const [orderId, entry] of byOrder) {
    const order = orderById.get(orderId);
    if (!order) continue;
    const receivedCentavos = entry.lines.reduce((s, l) => s + l.amountCentavos, 0);
    (entry.partial ? review.partial : review.ready).push({ order, lines: entry.lines, receivedCentavos });
  }
  review.ready.sort((a, b) => a.order.orderNumber.localeCompare(b.order.orderNumber));

  for (const l of lines) {
    if (l.status === "ambiguous") {
      review.review.push({
        line: toReviewLine(l),
        candidates: (l.reviewOrderIds ?? []).map((id) => orderById.get(id)).filter((o): o is ReviewOrder => Boolean(o)),
      });
    } else if (l.status === "unmatched") {
      review.unmatched.push(toReviewLine(l));
    }
  }
  return review;
}

/** The order card's one line about the statement (36b). */
export interface OrderStatementMatch {
  kind: "found" | "partial" | "over" | "reversed";
  receivedCentavos: number;
  dueCentavos: number;
  lineCount: number;
  accountKey: string;
  occurredAt: string;
  reference: string | null;
  viaScreenshotReference: boolean;
}

export async function statementMatchesForOrders(tenantId: string, orderIds: string[]): Promise<Map<string, OrderStatementMatch>> {
  const out = new Map<string, OrderStatementMatch>();
  if (orderIds.length === 0) return out;
  const db = getDb();
  const rows = await db
    .select({
      orderId: gumapayPaymentMatches.orderId,
      outcome: gumapayPaymentMatches.outcome,
      rule: gumapayPaymentMatches.rule,
      amount: gumapayPaymentMatches.allocatedAmount,
      lineStatus: gumapayTransactions.status,
      accountKey: gumapayTransactions.accountKey,
      occurredAt: gumapayTransactions.occurredAt,
      reference: gumapayTransactions.providerReference,
      total: orders.total,
      giftCardAmount: orders.giftCardAmount,
    })
    .from(gumapayPaymentMatches)
    .innerJoin(gumapayTransactions, eq(gumapayTransactions.id, gumapayPaymentMatches.transactionId))
    .innerJoin(orders, eq(orders.id, gumapayPaymentMatches.orderId))
    .where(
      and(
        eq(gumapayPaymentMatches.tenantId, tenantId),
        inArray(gumapayPaymentMatches.orderId, orderIds),
        inArray(gumapayPaymentMatches.outcome, ["proposed", "reversed"])
      )
    )
    .orderBy(gumapayTransactions.occurredAt);

  const grouped = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = grouped.get(r.orderId) ?? [];
    list.push(r);
    grouped.set(r.orderId, list);
  }
  for (const [orderId, list] of grouped) {
    const reversed = list.find((r) => r.outcome === "reversed");
    const live = list.filter((r) => r.outcome === "proposed");
    const pick = reversed ?? live[live.length - 1]!;
    const dueCentavos = Math.max(0, decimalToCentavos(pick.total) - decimalToCentavos(pick.giftCardAmount ?? "0"));
    const receivedCentavos = (reversed ? [reversed] : live).reduce((s, r) => s + decimalToCentavos(r.amount), 0);
    out.set(orderId, {
      kind: reversed ? "reversed" : live.some((r) => r.lineStatus === "partial") ? "partial" : receivedCentavos > dueCentavos ? "over" : "found",
      receivedCentavos,
      dueCentavos,
      lineCount: reversed ? 1 : live.length,
      accountKey: pick.accountKey,
      occurredAt: pick.occurredAt.toISOString(),
      reference: pick.reference,
      viaScreenshotReference: live.some((r) => r.rule === "proof_reference"),
    });
  }
  return out;
}
