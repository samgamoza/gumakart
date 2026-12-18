import { and, eq, inArray } from "drizzle-orm";
import { centavosToDecimal } from "@gumakart/gumapay";
import type { getDb } from "../client";
import { gumapayPaymentMatches, gumapayTransactions, orders, webhookEndpoints, webhookEvents } from "../schema/index";
import type { WebhookEventName } from "../types/developer";

/**
 * Phase 36d (docs/PHASE-36-GUMAPAY-SPEC.md): GumaPay's outbound webhook events, sent through the
 * Phase 15 pipeline (signed, retried, delivery history). Nothing new is delivered here: an event is a
 * `webhook_events` row written in the same transaction as the change, and the existing cron fans it
 * out and sends it. So matching never waits on a delivery.
 *
 * Unlike order events (whose payload is the order as it is when fanned out), a GumaPay event's
 * `data.object` is frozen here, when it happens: the facts that made it, not a later state.
 * Payloads carry amounts, references and order numbers only. No sender names or statement memos.
 */

type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type GumapayWebhookEvent = Extract<
  WebhookEventName,
  "payment.matched" | "payment.mismatched" | "payment.review_needed" | "payment.reversed" | "cod.remittance_short" | "cod.remittance_overdue" | "reconciliation.completed"
>;

export interface GumapayEventInput {
  event: GumapayWebhookEvent;
  /** webhook_events.entity_type (≤ 20 chars). */
  entityType: "gumapay_line" | "cod_parcel" | "gumapay_report";
  entityId: string;
  object: Record<string, unknown>;
}

/** Writes the events that one of the shop's active endpoints subscribes to. Returns how many. */
export async function emitGumapayEvents(tx: Tx, tenantId: string, events: GumapayEventInput[]): Promise<number> {
  if (events.length === 0) return 0;
  const endpoints = await tx
    .select({ events: webhookEndpoints.events })
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.tenantId, tenantId), eq(webhookEndpoints.active, true)));
  const wanted = new Set(endpoints.flatMap((e) => e.events));
  const rows = events.filter((e) => wanted.has("*") || wanted.has(e.event));
  if (rows.length === 0) return 0;
  await tx.insert(webhookEvents).values(
    rows.map((e) => ({
      tenantId,
      event: e.event,
      entityType: e.entityType,
      entityId: e.entityId,
      // Read by fanOutWebhookEvents as the envelope's data.object.
      payloadJson: { object: { kind: e.entityType, ...e.object } },
    }))
  );
  return rows.length;
}

type LineRow = typeof gumapayTransactions.$inferSelect;

/** A statement line as webhook consumers see it. */
export function lineObject(l: LineRow): Record<string, unknown> {
  return {
    id: l.id,
    account: l.accountKey,
    direction: l.direction,
    amount: l.amount,
    currency: l.currency,
    occurred_at: l.occurredAt.toISOString(),
    reference: l.providerReference,
    status: l.status,
  };
}

export interface OrderRef {
  orderNumber: string;
  dueCentavos: number;
}

function orderRef(id: string, info: Map<string, OrderRef>): Record<string, unknown> {
  const o = info.get(id);
  return { id, order_number: o?.orderNumber ?? null, amount_due: o ? centavosToDecimal(o.dueCentavos) : null };
}

/**
 * The matcher's events for one run: new proposals (matched or mismatched), lines that newly need the
 * seller's eye, and newly found reversals (one per outgoing line that reverses a payment).
 */
export async function emitMatchingEvents(
  tx: Tx,
  tenantId: string,
  input: {
    proposals: Array<{ lineId: string; orderId: string; amountCentavos: number; rule: string }>;
    reviewLines: Array<{ line: LineRow; orderIds: string[]; reason: string | null }>;
    reversals: Array<{ line: LineRow; reversesLineId: string }>;
    lineById: Map<string, LineRow>;
    orderInfo: Map<string, OrderRef>;
  }
): Promise<number> {
  const events: GumapayEventInput[] = [];
  for (const p of input.proposals) {
    const line = input.lineById.get(p.lineId);
    if (!line) continue;
    const mismatched = p.rule === "order_ref_partial" || p.rule === "order_ref_over";
    events.push({
      event: mismatched ? "payment.mismatched" : "payment.matched",
      entityType: "gumapay_line",
      entityId: line.id,
      object: {
        line: lineObject(line),
        order: orderRef(p.orderId, input.orderInfo),
        allocated_amount: centavosToDecimal(p.amountCentavos),
        rule: p.rule,
        confirmed: false,
      },
    });
  }
  for (const r of input.reviewLines) {
    events.push({
      event: "payment.review_needed",
      entityType: "gumapay_line",
      entityId: r.line.id,
      object: { line: lineObject(r.line), reason: r.reason, candidate_orders: r.orderIds.map((id) => orderRef(id, input.orderInfo)) },
    });
  }
  if (input.reversals.length) {
    const targets = input.reversals.map((r) => r.reversesLineId);
    // tenant-scope: reads only — scoped by tenant on both tables.
    const hit = await tx
      .select({ transactionId: gumapayPaymentMatches.transactionId, orderId: orders.id, orderNumber: orders.orderNumber })
      .from(gumapayPaymentMatches)
      .innerJoin(orders, eq(orders.id, gumapayPaymentMatches.orderId))
      .where(and(eq(gumapayPaymentMatches.tenantId, tenantId), eq(orders.tenantId, tenantId), inArray(gumapayPaymentMatches.transactionId, targets)));
    const reversedLines = await tx
      .select()
      .from(gumapayTransactions)
      .where(and(eq(gumapayTransactions.tenantId, tenantId), inArray(gumapayTransactions.id, targets)));
    const byId = new Map(reversedLines.map((l) => [l.id, l]));
    for (const r of input.reversals) {
      const seen = new Set<string>();
      const affected = hit.filter((h) => h.transactionId === r.reversesLineId && !seen.has(h.orderId) && seen.add(h.orderId));
      const target = byId.get(r.reversesLineId);
      events.push({
        event: "payment.reversed",
        entityType: "gumapay_line",
        entityId: r.line.id,
        object: {
          line: lineObject(r.line),
          reversed_line: target ? lineObject(target) : { id: r.reversesLineId },
          orders: affected.map((a) => ({ id: a.orderId, order_number: a.orderNumber })),
          // GumaPay never changes the order: a reversed payment is for the seller to sort out.
          order_changed: false,
        },
      });
    }
  }
  return emitGumapayEvents(tx, tenantId, events);
}
