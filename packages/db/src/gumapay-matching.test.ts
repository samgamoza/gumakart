/**
 * Phase 36b (migration 0060): GumaPay matching against a real database — the allocation race, confirm
 * through confirm_payment, reject, reversal after confirmation, bulk confirm, tenant scope.
 * Local Postgres only, like the other integration tests.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { and, eq, inArray, sql } from "drizzle-orm";
import { closeDb, getDb } from "./client";
import { confirmStatementPayment, linkStatementLine, rejectStatementMatches, undoStatementLine } from "./queries/gumapay-decisions";
import { runPaymentMatching } from "./queries/gumapay-matching";
import { listPaymentReview } from "./queries/gumapay-review";
import {
  domainEvents,
  gumapayPaymentMatches,
  gumapayTransactions,
  orderStatusHistory,
  orders,
  paymentTransactions,
  tenantWallets,
  tenants,
  walletLedgerEntries,
} from "./schema/index";

const url = process.env.DATABASE_URL ?? "";
if (/neon\.tech|neon\.database|amazonaws|supabase|render\.com/i.test(url)) throw new Error("Refusing to run destructive tests against a hosted database.");
if (!url) throw new Error("DATABASE_URL is not set (use the local Postgres).");

const db = getDb();
const run = randomUUID().slice(0, 8);
const shop = { id: "", prefix: "" };
const other = { id: "", prefix: "" };
let seq = 0;
const now = new Date();

async function makeOrder(tenant: { id: string; prefix: string }, total: string, extra: Partial<typeof orders.$inferInsert> = {}) {
  seq += 1;
  const [o] = await db
    .insert(orders)
    .values({
      tenantId: tenant.id,
      orderNumber: `${tenant.prefix}-${String(seq).padStart(4, "0")}`,
      status: "pending_payment",
      paymentStatus: "pending",
      orderState: "open",
      paymentState: "unpaid",
      fulfillmentState: "unfulfilled",
      paymentMethod: "gcash",
      subtotal: total,
      total,
      accessToken: randomUUID(),
      deliveryType: "delivery",
      ...extra,
    } as typeof orders.$inferInsert)
    .returning();
  return o!;
}

async function makeLine(tenantId: string, amount: string, extra: Partial<typeof gumapayTransactions.$inferInsert> = {}) {
  const [l] = await db
    .insert(gumapayTransactions)
    .values({
      tenantId,
      accountKey: "gcash",
      direction: "in",
      amount,
      occurredAt: new Date(now.getTime() - 60_000),
      lineHash: randomUUID().replace(/-/g, "").padEnd(64, "0"),
      ...extra,
    })
    .returning();
  return l!;
}

async function liveMatches(lineId: string) {
  return db
    .select()
    .from(gumapayPaymentMatches)
    .where(and(eq(gumapayPaymentMatches.transactionId, lineId), inArray(gumapayPaymentMatches.outcome, ["proposed", "confirmed"])));
}

before(async () => {
  for (const [t, label] of [[shop, "a"], [other, "b"]] as const) {
    const slug = `gp${label}${run}`;
    const [row] = await db
      .insert(tenants)
      .values({ slug, name: `GumaPay match ${label}`, status: "active", subscriptionPlan: "pro_live", settingsJson: {} })
      .returning();
    t.id = row!.id;
    t.prefix = slug.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
  }
});

after(async () => {
  for (const t of [shop, other]) {
    const orderIds = db.select({ id: orders.id }).from(orders).where(eq(orders.tenantId, t.id));
    await db.delete(gumapayTransactions).where(eq(gumapayTransactions.tenantId, t.id));
    await db.delete(domainEvents).where(eq(domainEvents.tenantId, t.id));
    await db.delete(walletLedgerEntries).where(eq(walletLedgerEntries.tenantId, t.id));
    await db.delete(tenantWallets).where(eq(tenantWallets.tenantId, t.id));
    await db.delete(paymentTransactions).where(eq(paymentTransactions.tenantId, t.id));
    await db.delete(orderStatusHistory).where(sql`${orderStatusHistory.orderId} in ${orderIds}`);
    await db.delete(orders).where(eq(orders.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.id, t.id));
  }
  await closeDb();
});

describe("GumaPay matching (36b)", () => {
  it("proposes, never confirms: the order stays unpaid after matching", async () => {
    const order = await makeOrder(shop, "1250.00");
    const line = await makeLine(shop.id, "1250.00", { memo: `bayad ${order.orderNumber.toLowerCase()}`, providerReference: `9${run.replace(/\D/g, "1")}00001` });
    await runPaymentMatching(shop.id);
    const [o] = await db.select().from(orders).where(eq(orders.id, order.id));
    assert.equal(o!.paymentState, "unpaid");
    const [l] = await db.select().from(gumapayTransactions).where(eq(gumapayTransactions.id, line.id));
    assert.equal(l!.status, "proposed");
    assert.equal((await liveMatches(line.id)).length, 1);
  });

  it("a second run with nothing new writes nothing", async () => {
    const again = await runPaymentMatching(shop.id);
    assert.equal(again.changed, 0);
  });

  it("two concurrent runs produce one allocation per line", async () => {
    const order = await makeOrder(shop, "500.00");
    const line = await makeLine(shop.id, "500.00", { memo: order.orderNumber });
    await Promise.all([runPaymentMatching(shop.id), runPaymentMatching(shop.id), runPaymentMatching(shop.id)]);
    assert.equal((await liveMatches(line.id)).length, 1);
  });

  it("the seller's confirm goes through confirm_payment: paid, reference saved, line matched, history written", async () => {
    const order = await makeOrder(shop, "800.00");
    const ref = `7${run.replace(/\D/g, "2")}00007`;
    const line = await makeLine(shop.id, "800.00", { memo: order.orderNumber, providerReference: ref });
    await runPaymentMatching(shop.id);
    const res = await confirmStatementPayment({ tenantId: shop.id, orderId: order.id, actorId: null });
    assert.ok(res.ok);
    const [o] = await db.select().from(orders).where(eq(orders.id, order.id));
    assert.equal(o!.paymentState, "paid");
    const [pay] = await db.select().from(paymentTransactions).where(and(eq(paymentTransactions.orderId, order.id), eq(paymentTransactions.status, "paid")));
    assert.equal(pay!.reference, ref);
    const [l] = await db.select().from(gumapayTransactions).where(eq(gumapayTransactions.id, line.id));
    assert.equal(l!.status, "matched");
    const [m] = await liveMatches(line.id);
    assert.equal(m!.outcome, "confirmed");
    assert.equal(m!.paymentTransactionId, pay!.id);
    const history = await db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, order.id));
    assert.ok(history.some((h) => h.event === "confirm_payment"));
  });

  it("a reversal after confirmation flags the order and changes nothing else", async () => {
    const order = await makeOrder(shop, "300.00");
    const ref = `5${run.replace(/\D/g, "3")}00005`;
    const line = await makeLine(shop.id, "300.00", { memo: order.orderNumber, providerReference: ref });
    await runPaymentMatching(shop.id);
    assert.ok((await confirmStatementPayment({ tenantId: shop.id, orderId: order.id, actorId: null })).ok);
    await makeLine(shop.id, "300.00", { direction: "out", providerReference: ref, memo: "Reversal" });
    await runPaymentMatching(shop.id);
    const [o] = await db.select().from(orders).where(eq(orders.id, order.id));
    assert.equal(o!.paymentState, "paid", "the order is not touched");
    const review = await listPaymentReview(shop.id);
    assert.ok(review.reversedPaid.some((r) => r.order.id === order.id && r.line.id === line.id));
  });

  it("Payment not received: the pair goes to review and is never proposed again; Undo gives it back", async () => {
    const order = await makeOrder(shop, "450.00");
    const line = await makeLine(shop.id, "450.00", { memo: order.orderNumber });
    await runPaymentMatching(shop.id);
    assert.equal(await rejectStatementMatches({ tenantId: shop.id, orderId: order.id, actorId: null }), 1);
    await runPaymentMatching(shop.id);
    const [l] = await db.select().from(gumapayTransactions).where(eq(gumapayTransactions.id, line.id));
    assert.equal(l!.status, "ambiguous");
    assert.equal(l!.reviewReason, "rejected_by_seller");
    assert.equal((await liveMatches(line.id)).length, 0);
    assert.ok((await undoStatementLine({ tenantId: shop.id, actorId: null, lineId: line.id })).ok);
    await runPaymentMatching(shop.id);
    assert.equal((await liveMatches(line.id)).length, 1);
  });

  it("partial then remainder: proposed together only when the sum equals the amount due", async () => {
    const order = await makeOrder(shop, "1250.00");
    const first = await makeLine(shop.id, "800.00", { memo: order.orderNumber });
    await runPaymentMatching(shop.id);
    const [a] = await db.select().from(gumapayTransactions).where(eq(gumapayTransactions.id, first.id));
    assert.equal(a!.status, "partial");
    const second = await makeLine(shop.id, "450.00", { memo: `${order.orderNumber} balance`, occurredAt: new Date(now.getTime() - 30_000) });
    await runPaymentMatching(shop.id);
    const rows = await db.select().from(gumapayTransactions).where(inArray(gumapayTransactions.id, [first.id, second.id]));
    assert.deepEqual(rows.map((r) => r.status).sort(), ["proposed", "proposed"]);
  });

  it("bulk confirm of 20 orders: 20 confirm_payment actions, 20 paid orders", async () => {
    const made = [];
    for (let i = 0; i < 20; i += 1) {
      const o = await makeOrder(shop, `${100 + i}.00`);
      await makeLine(shop.id, `${100 + i}.00`, { memo: o.orderNumber });
      made.push(o);
    }
    await runPaymentMatching(shop.id);
    for (const o of made) assert.ok((await confirmStatementPayment({ tenantId: shop.id, orderId: o.id, actorId: null })).ok);
    const paid = await db.select().from(orders).where(inArray(orders.id, made.map((o) => o.id)));
    assert.equal(paid.filter((o) => o.paymentState === "paid").length, 20);
    const history = await db.select().from(orderStatusHistory).where(inArray(orderStatusHistory.orderId, made.map((o) => o.id)));
    assert.equal(history.filter((h) => h.event === "confirm_payment").length, 20);
  });

  it("shop B can't link, confirm or see shop A's lines", async () => {
    const order = await makeOrder(shop, "999.00");
    const line = await makeLine(shop.id, "999.00", { memo: order.orderNumber });
    await runPaymentMatching(shop.id);
    const otherOrder = await makeOrder(other, "999.00");
    assert.equal((await linkStatementLine({ tenantId: other.id, actorId: null, lineId: line.id, orderId: otherOrder.id })).ok, false);
    assert.equal((await confirmStatementPayment({ tenantId: other.id, orderId: order.id, actorId: null })).ok, false);
    const review = await listPaymentReview(other.id);
    assert.equal(review.ready.length + review.review.length + review.unmatched.length, 0);
  });
});
