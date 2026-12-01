/**
 * COD follow-up (migration 0053, docs/COD-FOLLOW-UP.md).
 *
 * A COD delivery order starts "pending" when the shop asks for confirmation (default on). The buyer
 * confirms with one tap on their order page, or the seller confirms after a call or text. "Couldn't
 * reach" keeps it in the queue and counts the attempt. Packing an unconfirmed COD order is refused by
 * planOrderAction; the seller's "Confirmed — pack it" confirms first, then packs.
 *
 * Every write is tenant-scoped (or token-checked for the buyer), runs on a locked row, and is
 * idempotent: confirming twice, or after the order moved on, changes nothing.
 */
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../client";
import { orders, orderStatusHistory, type CodConfirmationState } from "../schema/index";
import { describeStates, legacyStatusOf, needsCodConfirmation } from "./order-state";
import { factsOf } from "./order-lifecycle";

export type CodConfirmResult =
  | { ok: true; changed: boolean; codConfirmation: CodConfirmationState | null; attempts: number }
  | { ok: false; reason: "not_found" | "not_needed" | "closed"; message: string };

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

async function lockForCod(tx: Tx, orderId: string, tenantId: string) {
  const [row] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
    .limit(1)
    .for("update");
  return row ?? null;
}

async function history(tx: Tx, row: typeof orders.$inferSelect, event: string, note: string, actorId: string | null) {
  const facts = factsOf(row);
  await tx.insert(orderStatusHistory).values({
    orderId: row.id,
    status: legacyStatusOf(facts),
    event,
    fromState: describeStates(facts),
    toState: describeStates(facts),
    note,
    actorId,
  });
}

/** Buyer or seller confirms the COD order. Idempotent; refuses closed or already-shipped orders. */
export async function confirmCodOrder(input: {
  tenantId: string;
  orderId: string;
  by: "buyer" | "seller";
  actorId?: string | null;
  now?: Date;
}): Promise<CodConfirmResult> {
  const now = input.now ?? new Date();
  return getDb().transaction(async (tx) => {
    const row = await lockForCod(tx, input.orderId, input.tenantId);
    if (!row) return { ok: false, reason: "not_found", message: "Order not found." } as const;
    if (row.codConfirmation === "confirmed") {
      return { ok: true, changed: false, codConfirmation: "confirmed", attempts: row.codAttempts } as const;
    }
    if (!row.codConfirmation) return { ok: false, reason: "not_needed", message: "This order doesn't need a COD confirmation." } as const;
    if (!needsCodConfirmation(factsOf(row))) {
      return { ok: false, reason: "closed", message: "This order was already packed, shipped or closed." } as const;
    }
    await tx
      .update(orders)
      .set({ codConfirmation: "confirmed", codConfirmedAt: now, codConfirmedBy: input.by })
      .where(and(eq(orders.id, row.id), eq(orders.tenantId, input.tenantId)));
    await history(tx, row, "cod_confirmed", input.by === "buyer" ? "Buyer confirmed the COD order" : "Seller confirmed the COD order with the buyer", input.actorId ?? null);
    return { ok: true, changed: true, codConfirmation: "confirmed", attempts: row.codAttempts } as const;
  });
}

/** The seller called or texted and couldn't reach the buyer. Stays in the queue; the attempt is counted. */
export async function markCodUnreachable(input: { tenantId: string; orderId: string; actorId?: string | null; now?: Date }): Promise<CodConfirmResult> {
  const now = input.now ?? new Date();
  return getDb().transaction(async (tx) => {
    const row = await lockForCod(tx, input.orderId, input.tenantId);
    if (!row) return { ok: false, reason: "not_found", message: "Order not found." } as const;
    if (!row.codConfirmation) return { ok: false, reason: "not_needed", message: "This order doesn't need a COD confirmation." } as const;
    if (row.codConfirmation === "confirmed") {
      return { ok: true, changed: false, codConfirmation: "confirmed", attempts: row.codAttempts } as const;
    }
    if (!needsCodConfirmation(factsOf(row))) {
      return { ok: false, reason: "closed", message: "This order was already packed, shipped or closed." } as const;
    }
    const attempts = Math.min(row.codAttempts + 1, 99);
    await tx
      .update(orders)
      .set({ codConfirmation: "unreachable", codAttempts: sql`least(${orders.codAttempts} + 1, 99)`, codLastAttemptAt: now })
      .where(and(eq(orders.id, row.id), eq(orders.tenantId, input.tenantId)));
    await history(tx, row, "cod_unreachable", `Couldn't reach the buyer to confirm COD (attempt ${attempts})`, input.actorId ?? null);
    return { ok: true, changed: true, codConfirmation: "unreachable", attempts } as const;
  });
}

export { codConfirmationForNewOrder } from "./order-state";
