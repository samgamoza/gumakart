import { and, desc, eq, inArray } from "drizzle-orm";
import { decimalToCentavos } from "@gumakart/gumapay";
import { getDb } from "../client";
import { gumapayPaymentMatches, gumapayTransactions, orders, paymentTransactions } from "../schema/index";
import { recordAuditEvent } from "./audit";
import { lockShopMatching } from "./gumapay-matching";
import { applyOrderActionInTx, applyWalletEffects, type ApplyOrderActionResult } from "./order-lifecycle";
import { OrderError } from "./order-status";

/**
 * Phase 36b (docs/PHASE-36-GUMAPAY-SPEC.md): what the seller decides about a statement match.
 *
 * Only `confirmStatementPayment` changes an order, and only through the existing `confirm_payment`
 * action with source "seller" (decision B: the seller always confirms). Every decision writes an
 * audit line. Each runs under the shop's matching lock, so it can't race the matcher.
 */

type Actor = { tenantId: string; actorId: string | null; actorLabel?: string | null };

/** Returned when the proposal went away between the check and the click (the caller falls back). */
export const NO_STATEMENT_PROPOSAL = "No statement payment is waiting for this order.";

export type DecisionOutcome = { ok: true } | { ok: false; error: string };

function audit(actor: Actor, action: string, entityId: string, details: Record<string, unknown>) {
  return recordAuditEvent({
    tenantId: actor.tenantId,
    actorId: actor.actorId,
    actorLabel: actor.actorLabel ?? null,
    action,
    entityType: "gumapay_payment_match",
    entityId,
    details,
  });
}

/** True when the order has a statement line waiting for the seller's Confirm payment. */
export async function orderHasProposedMatch(tenantId: string, orderId: string): Promise<boolean> {
  const db = getDb();
  const [row] = await db
    .select({ id: gumapayPaymentMatches.id })
    .from(gumapayPaymentMatches)
    .where(
      and(
        eq(gumapayPaymentMatches.tenantId, tenantId),
        eq(gumapayPaymentMatches.orderId, orderId),
        eq(gumapayPaymentMatches.outcome, "proposed")
      )
    )
    .limit(1);
  return Boolean(row);
}

/**
 * The seller confirms an order whose payment was found in a statement. In one transaction: the order
 * goes through `confirm_payment` (source seller), the payment row gets the statement's reference, the
 * matches become confirmed and their lines matched. Wallet effects follow after commit, as for any
 * confirmed payment.
 */
export async function confirmStatementPayment(
  actor: Actor & { orderId: string; note?: string }
): Promise<{ ok: true; orderNumber: string; transitioned: boolean; lines: number } | { ok: false; error: string }> {
  const db = getDb();
  let applied: ApplyOrderActionResult | null = null;
  let lineCount = 0;
  let amountCentavos = 0;
  try {
    await db.transaction(async (tx) => {
      await lockShopMatching(tx, actor.tenantId);
      const proposed = await tx
        .select({
          id: gumapayPaymentMatches.id,
          transactionId: gumapayPaymentMatches.transactionId,
          allocatedAmount: gumapayPaymentMatches.allocatedAmount,
          providerReference: gumapayTransactions.providerReference,
          accountKey: gumapayTransactions.accountKey,
          occurredAt: gumapayTransactions.occurredAt,
        })
        .from(gumapayPaymentMatches)
        .innerJoin(gumapayTransactions, eq(gumapayTransactions.id, gumapayPaymentMatches.transactionId))
        .where(
          and(
            eq(gumapayPaymentMatches.tenantId, actor.tenantId),
            eq(gumapayPaymentMatches.orderId, actor.orderId),
            eq(gumapayPaymentMatches.outcome, "proposed")
          )
        )
        .orderBy(gumapayTransactions.occurredAt);
      if (proposed.length === 0) throw new OrderError(NO_STATEMENT_PROPOSAL, "INVALID_TRANSITION");

      const refs = proposed.map((p) => p.providerReference).filter((r): r is string => Boolean(r));
      const account = proposed[0]!.accountKey.split(":")[0];
      applied = await applyOrderActionInTx(tx, {
        orderId: actor.orderId,
        tenantId: actor.tenantId,
        action: { type: "confirm_payment" },
        source: "seller",
        actorId: actor.actorId,
        note:
          actor.note ??
          `Payment confirmed by seller — found in the shop's ${account === "maya" ? "Maya" : account === "bank" ? "bank" : "GCash"} statement${refs.length ? ` (ref ${refs.join(", ").slice(0, 80)})` : ""}`,
      });

      const now = new Date();
      const [payRow] = await tx
        .select({ id: paymentTransactions.id, reference: paymentTransactions.reference })
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.tenantId, actor.tenantId),
            eq(paymentTransactions.orderId, actor.orderId),
            eq(paymentTransactions.status, "paid")
          )
        )
        .orderBy(desc(paymentTransactions.paidAt))
        .limit(1);
      if (payRow && !payRow.reference && refs.length) {
        await tx
          .update(paymentTransactions)
          .set({ reference: refs.join(" + ").slice(0, 120) })
          .where(and(eq(paymentTransactions.id, payRow.id), eq(paymentTransactions.tenantId, actor.tenantId)));
      }

      await tx
        .update(gumapayPaymentMatches)
        .set({ outcome: "confirmed", decidedBy: actor.actorId, decidedAt: now, paymentTransactionId: payRow?.id ?? null })
        .where(and(eq(gumapayPaymentMatches.tenantId, actor.tenantId), inArray(gumapayPaymentMatches.id, proposed.map((p) => p.id))));
      await tx
        .update(gumapayTransactions)
        .set({ status: "matched", matchedAt: now, reviewReason: null, reviewOrderIds: [actor.orderId] })
        .where(
          and(
            eq(gumapayTransactions.tenantId, actor.tenantId),
            inArray(gumapayTransactions.id, proposed.map((p) => p.transactionId))
          )
        );
      lineCount = proposed.length;
      amountCentavos = proposed.reduce((s, p) => s + decimalToCentavos(p.allocatedAmount), 0);
    });
  } catch (error) {
    if (error instanceof OrderError) return { ok: false, error: error.message };
    throw error;
  }

  const result = applied as ApplyOrderActionResult | null;
  if (!result) return { ok: false, error: "Could not confirm payment." };
  await applyWalletEffects(result);
  await audit(actor, "gumapay.match_confirmed", actor.orderId, {
    orderNumber: result.orderNumber,
    lines: lineCount,
    amountCentavos,
    transitioned: result.changed,
  });
  return { ok: true, orderNumber: result.orderNumber, transitioned: result.changed, lines: lineCount };
}

/**
 * "Payment not received" on an order with a proposal: the proposals become rejected and their lines
 * go to Payments to check, so the matcher never proposes the same pair again.
 */
export async function rejectStatementMatches(actor: Actor & { orderId: string }): Promise<number> {
  const db = getDb();
  const rejected = await db.transaction(async (tx) => {
    await lockShopMatching(tx, actor.tenantId);
    const rows = await tx
      .update(gumapayPaymentMatches)
      .set({ outcome: "rejected", decidedBy: actor.actorId, decidedAt: new Date() })
      .where(
        and(
          eq(gumapayPaymentMatches.tenantId, actor.tenantId),
          eq(gumapayPaymentMatches.orderId, actor.orderId),
          eq(gumapayPaymentMatches.outcome, "proposed")
        )
      )
      .returning({ transactionId: gumapayPaymentMatches.transactionId });
    if (rows.length) {
      await tx
        .update(gumapayTransactions)
        .set({ status: "ambiguous", reviewReason: "rejected_by_seller", reviewOrderIds: [actor.orderId] })
        .where(
          and(
            eq(gumapayTransactions.tenantId, actor.tenantId),
            inArray(gumapayTransactions.id, rows.map((r) => r.transactionId))
          )
        );
    }
    return rows.length;
  });
  if (rejected) await audit(actor, "gumapay.match_rejected", actor.orderId, { lines: rejected });
  return rejected;
}

async function lockLine(tx: Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0], tenantId: string, lineId: string) {
  const [line] = await tx
    .select()
    .from(gumapayTransactions)
    .where(and(eq(gumapayTransactions.id, lineId), eq(gumapayTransactions.tenantId, tenantId)))
    .limit(1)
    .for("update");
  return line ?? null;
}

/** The seller says which order a payment is for. It becomes a proposal, confirmed with Confirm payment. */
export async function linkStatementLine(actor: Actor & { lineId: string; orderId: string }): Promise<DecisionOutcome> {
  const db = getDb();
  const outcome = await db.transaction(async (tx): Promise<DecisionOutcome & { orderNumber?: string }> => {
    await lockShopMatching(tx, actor.tenantId);
    const line = await lockLine(tx, actor.tenantId, actor.lineId);
    if (!line) return { ok: false, error: "Payment not found." };
    if (line.direction !== "in") return { ok: false, error: "That line is money going out, not a payment." };
    if (!["unmatched", "ambiguous", "partial", "proposed"].includes(line.status)) {
      return { ok: false, error: "This payment is already settled. Undo it first." };
    }
    const [order] = await tx
      .select({ id: orders.id, orderNumber: orders.orderNumber, orderState: orders.orderState, paymentState: orders.paymentState })
      .from(orders)
      .where(and(eq(orders.id, actor.orderId), eq(orders.tenantId, actor.tenantId)))
      .limit(1);
    if (!order) return { ok: false, error: "Order not found." };
    if (order.orderState !== "open" || !["unpaid", "pending_verification", "failed", "cod_due"].includes(order.paymentState ?? "")) {
      return { ok: false, error: `${order.orderNumber} is already paid or closed.` };
    }
    const now = new Date();
    await tx
      .update(gumapayPaymentMatches)
      .set({ outcome: "superseded", decidedBy: actor.actorId, decidedAt: now })
      .where(
        and(
          eq(gumapayPaymentMatches.tenantId, actor.tenantId),
          eq(gumapayPaymentMatches.transactionId, line.id),
          eq(gumapayPaymentMatches.outcome, "proposed")
        )
      );
    await tx.insert(gumapayPaymentMatches).values({
      tenantId: actor.tenantId,
      transactionId: line.id,
      orderId: order.id,
      allocatedAmount: line.amount,
      rule: "manual",
      outcome: "proposed",
      decidedBy: actor.actorId,
      decidedAt: now,
    });
    await tx
      .update(gumapayTransactions)
      .set({ status: "proposed", reviewReason: null, reviewOrderIds: [order.id] })
      .where(and(eq(gumapayTransactions.id, line.id), eq(gumapayTransactions.tenantId, actor.tenantId)));
    return { ok: true, orderNumber: order.orderNumber };
  });
  if (outcome.ok) await audit(actor, "gumapay.line_linked", actor.lineId, { orderId: actor.orderId, orderNumber: outcome.orderNumber });
  return outcome.ok ? { ok: true } : outcome;
}

/** "Not an order payment": the line leaves every list (it stays in reports). */
export async function ignoreStatementLine(actor: Actor & { lineId: string }): Promise<DecisionOutcome> {
  const db = getDb();
  const outcome = await db.transaction(async (tx): Promise<DecisionOutcome> => {
    await lockShopMatching(tx, actor.tenantId);
    const line = await lockLine(tx, actor.tenantId, actor.lineId);
    if (!line) return { ok: false, error: "Payment not found." };
    if (line.status === "matched") return { ok: false, error: "This payment is confirmed on an order." };
    await tx
      .update(gumapayPaymentMatches)
      .set({ outcome: "superseded", decidedBy: actor.actorId, decidedAt: new Date() })
      .where(
        and(
          eq(gumapayPaymentMatches.tenantId, actor.tenantId),
          eq(gumapayPaymentMatches.transactionId, line.id),
          eq(gumapayPaymentMatches.outcome, "proposed")
        )
      );
    await tx
      .update(gumapayTransactions)
      .set({ status: "ignored", reviewReason: null })
      .where(and(eq(gumapayTransactions.id, line.id), eq(gumapayTransactions.tenantId, actor.tenantId)));
    return { ok: true };
  });
  if (outcome.ok) await audit(actor, "gumapay.line_ignored", actor.lineId, {});
  return outcome;
}

/**
 * Undo the seller's own decision on a line: an "ignored", a link, or a "not received". The line goes
 * back to the matcher. A confirmed payment can't be undone here (the order is paid: refund instead).
 */
export async function undoStatementLine(actor: Actor & { lineId: string }): Promise<DecisionOutcome> {
  const db = getDb();
  const outcome = await db.transaction(async (tx): Promise<DecisionOutcome> => {
    await lockShopMatching(tx, actor.tenantId);
    const line = await lockLine(tx, actor.tenantId, actor.lineId);
    if (!line) return { ok: false, error: "Payment not found." };
    if (line.status === "matched") return { ok: false, error: "This payment is confirmed on an order. Refund the order instead." };
    const now = new Date();
    await tx
      .update(gumapayPaymentMatches)
      .set({ outcome: "superseded", decidedBy: actor.actorId, decidedAt: now })
      .where(
        and(
          eq(gumapayPaymentMatches.tenantId, actor.tenantId),
          eq(gumapayPaymentMatches.transactionId, line.id),
          inArray(gumapayPaymentMatches.outcome, ["proposed", "rejected"])
        )
      );
    await tx
      .update(gumapayTransactions)
      .set({ status: "unmatched", reviewReason: null, reviewOrderIds: [] })
      .where(and(eq(gumapayTransactions.id, line.id), eq(gumapayTransactions.tenantId, actor.tenantId)));
    return { ok: true };
  });
  if (outcome.ok) await audit(actor, "gumapay.line_undone", actor.lineId, {});
  return outcome;
}
