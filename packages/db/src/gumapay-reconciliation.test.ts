/**
 * Phase 36d (migration 0062): the reconciliation report, saved runs and GumaPay webhook events against a
 * real database. Local Postgres only, like the other integration tests.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { and, eq, inArray, sql } from "drizzle-orm";
import { closeDb, getDb } from "./client";
import { fanOutWebhookEvents } from "./queries/developer";
import { linkStatementLine, undoStatementLine } from "./queries/gumapay-decisions";
import { runPaymentMatching } from "./queries/gumapay-matching";
import { buildShopReconciliation, getReconciliationRun, listReconciliationRuns, saveReconciliationRun } from "./queries/gumapay-reconciliation";
import {
  domainEvents,
  gumapayReconciliationRuns,
  gumapayTransactions,
  orderStatusHistory,
  orders,
  paymentTransactions,
  tenants,
  webhookDeliveries,
  webhookEndpoints,
  webhookEvents,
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
const range = { from: new Date(now.getTime() - 7 * 86_400_000), to: new Date(now.getTime() + 86_400_000), label: "Test week" };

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

async function eventsFor(tenantId: string, event?: string) {
  return db
    .select()
    .from(webhookEvents)
    .where(and(eq(webhookEvents.tenantId, tenantId), ...(event ? [eq(webhookEvents.event, event)] : [])));
}

before(async () => {
  for (const [t, label] of [[shop, "a"], [other, "b"]] as const) {
    const slug = `gr${label}${run}`;
    const [row] = await db
      .insert(tenants)
      .values({ slug, name: `GumaPay recon ${label}`, status: "active", subscriptionPlan: "pro_live", settingsJson: {} })
      .returning();
    t.id = row!.id;
    t.prefix = slug.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
  }
  // Only the first shop listens for GumaPay events.
  await db.insert(webhookEndpoints).values({
    tenantId: shop.id,
    url: "https://example.com/hook",
    events: ["payment.matched", "payment.mismatched", "payment.review_needed", "payment.reversed", "reconciliation.completed"],
    secretSealed: "test-sealed-secret",
    createdByName: "test",
  });
});

after(async () => {
  for (const t of [shop, other]) {
    const orderIds = db.select({ id: orders.id }).from(orders).where(eq(orders.tenantId, t.id));
    await db.delete(webhookDeliveries).where(eq(webhookDeliveries.tenantId, t.id));
    await db.delete(webhookEvents).where(eq(webhookEvents.tenantId, t.id));
    await db.delete(webhookEndpoints).where(eq(webhookEndpoints.tenantId, t.id));
    await db.delete(gumapayReconciliationRuns).where(eq(gumapayReconciliationRuns.tenantId, t.id));
    await db.delete(gumapayTransactions).where(eq(gumapayTransactions.tenantId, t.id));
    await db.delete(domainEvents).where(eq(domainEvents.tenantId, t.id));
    await db.delete(paymentTransactions).where(eq(paymentTransactions.tenantId, t.id));
    await db.delete(orderStatusHistory).where(sql`${orderStatusHistory.orderId} in ${orderIds}`);
    await db.delete(orders).where(eq(orders.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.id, t.id));
  }
  await closeDb();
});

describe("GumaPay reconciliation (36d)", () => {
  it("matching writes payment.matched for a subscribed shop, frozen, without sender names or memos", async () => {
    const order = await makeOrder(shop, "1250.00");
    const line = await makeLine(shop.id, "1250.00", { memo: `bayad ${order.orderNumber}`, counterpartyName: "Juan Dela Cruz" });
    await runPaymentMatching(shop.id);
    const evs = (await eventsFor(shop.id, "payment.matched")).filter((e) => e.entityId === line.id);
    assert.equal(evs.length, 1);
    const object = (evs[0]!.payloadJson as { object: Record<string, unknown> }).object;
    assert.equal(object.kind, "gumapay_line");
    assert.equal((object.order as { order_number: string }).order_number, order.orderNumber);
    const text = JSON.stringify(object);
    assert.ok(!text.includes("Juan") && !text.includes("bayad"), text);

    // A second run with nothing new writes no second event.
    await runPaymentMatching(shop.id);
    assert.equal((await eventsFor(shop.id, "payment.matched")).filter((e) => e.entityId === line.id).length, 1);
  });

  it("a part payment is payment.mismatched", async () => {
    const order = await makeOrder(shop, "900.00");
    const line = await makeLine(shop.id, "400.00", { memo: order.orderNumber });
    await runPaymentMatching(shop.id);
    assert.equal((await eventsFor(shop.id, "payment.mismatched")).filter((e) => e.entityId === line.id).length, 1);
  });

  it("a shop with no subscribed endpoint gets no event rows", async () => {
    const order = await makeOrder(other, "700.00");
    await makeLine(other.id, "700.00", { memo: order.orderNumber });
    await runPaymentMatching(other.id);
    assert.equal((await eventsFor(other.id)).length, 0);
  });

  it("fan-out sends the frozen object as data.object", async () => {
    await fanOutWebhookEvents({ tenantId: shop.id });
    const [ev] = await eventsFor(shop.id, "payment.matched");
    const envelope = ev!.payloadJson as { type: string; data: { object: { kind: string } } };
    assert.equal(envelope.type, "payment.matched");
    assert.equal(envelope.data.object.kind, "gumapay_line");
    const deliveries = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.eventId, ev!.id));
    assert.equal(deliveries.length, 1);
  });

  it("the report sorts orders and lines; totals equal their rows", async () => {
    const report = await buildShopReconciliation(shop.id, range, { account: null, locationId: null });
    const t = report.totals;
    assert.equal(t.orders.all.count, report.rows.orders.length);
    assert.equal(t.orders.waiting.count + t.orders.partial.count + t.orders.unpaid.count + t.orders.statement.count + t.orders.by_hand.count + t.orders.gateway.count + t.orders.reversed.count, t.orders.all.count);
    assert.ok(t.orders.waiting.count >= 1);
    assert.ok(t.orders.partial.count >= 1);
    assert.equal(t.lines.all.count, report.rows.lines.length);
    // Another shop's orders never appear.
    assert.ok(report.rows.orders.every((o) => o.orderNumber.startsWith(shop.prefix)));
  });

  it("an account filter keeps only that account and leaves COD out, saying why", async () => {
    const byAccount = await buildShopReconciliation(shop.id, range, { account: "maya", locationId: null });
    assert.equal(byAccount.rows.orders.length, 0);
    assert.ok(byAccount.omitted.some((o) => o.section === "cod"));
  });

  it("a saved run reads back unchanged after a later match is undone", async () => {
    const order = await makeOrder(shop, "640.00");
    const line = await makeLine(shop.id, "640.00", { memo: "salamat po" });
    const linked = await linkStatementLine({ tenantId: shop.id, actorId: null, lineId: line.id, orderId: order.id });
    assert.ok(linked.ok);
    const categoryNow = async () => (await buildShopReconciliation(shop.id, range, { account: null, locationId: null })).rows.orders.find((o) => o.orderId === order.id)!.category;
    const before = await categoryNow();

    const { run: saved } = await saveReconciliationRun({ tenantId: shop.id, actorId: null, actorLabel: "test", range, filter: { account: null, locationId: null } });
    const undone = await undoStatementLine({ tenantId: shop.id, actorId: null, lineId: line.id });
    assert.ok(undone.ok);
    assert.notEqual(await categoryNow(), before);

    const back = await getReconciliationRun(shop.id, saved.id);
    assert.ok(back);
    assert.deepEqual(back.run.totals, saved.totals);
    assert.equal(back.report.rows.orders.find((o) => o.orderId === order.id)!.category, before);
    assert.equal((await eventsFor(shop.id, "reconciliation.completed")).filter((e) => e.entityId === saved.id).length, 1);
  });

  it("saved runs are scoped to their shop", async () => {
    const [mine] = await listReconciliationRuns(shop.id);
    assert.ok(mine);
    assert.equal(await getReconciliationRun(other.id, mine.id), null);
    assert.equal((await listReconciliationRuns(other.id)).length, 0);
    const leaked = await db.select().from(gumapayReconciliationRuns).where(and(eq(gumapayReconciliationRuns.tenantId, other.id), inArray(gumapayReconciliationRuns.id, [mine.id])));
    assert.equal(leaked.length, 0);
  });
});
