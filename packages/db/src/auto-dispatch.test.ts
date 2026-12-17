/**
 * GUMA OS auto-dispatch (migration 0057): which orders get a rider booked automatically, which
 * BayanGo bookings count as "no rider" and move to a backup, and that a cancelled booking no longer
 * blocks booking the order again. Local Postgres only.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "./client";
import { createOrderForTenant } from "./queries/orders";
import { getOrderForDeliveryBooking } from "./queries/deliveries";
import {
  AUTO_DISPATCH_MAX_TRIES,
  listAutoDispatchCandidates,
  listStalledBayanGoBookings,
  markDeliveryCancelled,
  recordAutoDispatchAttempt,
} from "./queries/auto-dispatch";
import {
  autoDispatchAttempts,
  customers,
  deliveries,
  domainEvents,
  orderItems,
  orderStatusHistory,
  orders,
  productVariants,
  products,
  stockMovements,
  tenants,
} from "./schema/index";

const url = process.env.DATABASE_URL ?? "";
if (/neon\.tech|neon\.database|amazonaws|supabase|render\.com/i.test(url)) throw new Error("Refusing to run destructive tests against a hosted database.");
if (!url) throw new Error("DATABASE_URL is not set.");

const db = getDb();
const run = randomUUID().slice(0, 8);
const slug = `test-dispatch-${run}`;
let tenantId = "";
let productId = "";

const phone = () => `09${Math.floor(100000000 + Math.random() * 899999999)}`;

/** A delivery order, paid unless `paid: false`. */
async function readyOrder(opts: { paid?: boolean; deliveryType?: "delivery" | "pickup" } = {}) {
  const o = await createOrderForTenant({
    tenantSlug: slug,
    items: [{ productId, quantity: 1 }],
    customer: { name: "Rider Test", phone: phone() },
    deliveryType: opts.deliveryType ?? "delivery",
    deliveryAddress: { line1: "12 Sampaguita St, Brgy. Central, Quezon City" },
    paymentMethod: "gcash",
    deliveryFee: 0,
    minOrderAmount: 0,
  });
  if (opts.paid !== false) await db.update(orders).set({ paymentState: "paid" }).where(eq(orders.id, o.id));
  return o.id;
}
const candidateIds = async () => (await listAutoDispatchCandidates({ limit: 500 })).filter((c) => c.tenantId === tenantId).map((c) => c.orderId);
const stalledIds = async () => (await listStalledBayanGoBookings({ limit: 500 })).filter((c) => c.tenantId === tenantId).map((c) => c.orderId);
async function bayangoBooking(orderId: string, opts: { minAgo: number; status?: string; driver?: string | null }) {
  const [d] = await db
    .insert(deliveries)
    .values({ orderId, provider: "bayango", providerOrderId: `bg_${randomUUID().slice(0, 8)}`, status: opts.status ?? "pending", driverName: opts.driver ?? null, bookedAt: new Date(Date.now() - opts.minAgo * 60_000) })
    .returning();
  return d!.id;
}

describe("auto-dispatch", () => {
  before(async () => {
    const [t] = await db.insert(tenants).values({ slug, name: "Dispatch Shop", status: "active" }).returning();
    tenantId = t!.id;
    const [p] = await db.insert(products).values({ tenantId, title: "Leche Flan", slug: `flan-${run}`, status: "active", basePrice: "180.00" }).returning();
    productId = p!.id;
    await db.insert(productVariants).values({ productId, sku: `${slug}-v`, title: "Default", price: "180.00", stockQty: 100 });
  });

  after(async () => {
    const ids = db.select({ id: orders.id }).from(orders).where(eq(orders.tenantId, tenantId));
    await db.delete(autoDispatchAttempts).where(eq(autoDispatchAttempts.tenantId, tenantId));
    await db.delete(deliveries).where(sql`${deliveries.orderId} in ${ids}`);
    await db.delete(orderStatusHistory).where(sql`${orderStatusHistory.orderId} in ${ids}`);
    await db.delete(orderItems).where(sql`${orderItems.orderId} in ${ids}`);
    await db.delete(domainEvents).where(eq(domainEvents.tenantId, tenantId));
    await db.delete(stockMovements).where(eq(stockMovements.tenantId, tenantId));
    await db.delete(orders).where(eq(orders.tenantId, tenantId));
    await db.delete(customers).where(eq(customers.tenantId, tenantId));
    await db.delete(productVariants).where(eq(productVariants.productId, productId));
    await db.delete(products).where(eq(products.tenantId, tenantId));
    await db.delete(tenants).where(eq(tenants.id, tenantId));
    await closeDb();
  });

  it("a paid delivery order with no rider is due; unpaid and pickup orders are not", async () => {
    const paid = await readyOrder();
    const unpaid = await readyOrder({ paid: false });
    const pickup = await readyOrder({ deliveryType: "pickup" });
    const ids = await candidateIds();
    assert.ok(ids.includes(paid), "paid delivery order");
    assert.ok(!ids.includes(unpaid), "not paid yet");
    assert.ok(!ids.includes(pickup), "pickup needs no rider");
  });

  it("tries are limited and spaced; a live booking stops it; a cancelled one doesn't", async () => {
    const o = await readyOrder();
    await recordAutoDispatchAttempt({ tenantId, orderId: o, kind: "book", outcome: "failed", error: "no quote" });
    assert.ok(!(await candidateIds()).includes(o), "just tried: wait before the next try");
    await db.execute(sql`update auto_dispatch_attempts set created_at = now() - interval '6 minutes' where order_id = ${o}`);
    assert.ok((await candidateIds()).includes(o), "due again after the wait");
    for (let i = 1; i < AUTO_DISPATCH_MAX_TRIES; i++) await recordAutoDispatchAttempt({ tenantId, orderId: o, kind: "book", outcome: "failed" });
    await db.execute(sql`update auto_dispatch_attempts set created_at = now() - interval '6 minutes' where order_id = ${o}`);
    assert.ok(!(await candidateIds()).includes(o), `stops after ${AUTO_DISPATCH_MAX_TRIES} tries (the seller is alerted instead)`);

    const booked = await readyOrder();
    const dId = await bayangoBooking(booked, { minAgo: 1 });
    assert.ok(!(await candidateIds()).includes(booked), "already has a rider booking");
    await markDeliveryCancelled(dId);
    assert.ok((await candidateIds()).includes(booked), "a cancelled booking doesn't count");
    const forBooking = await getOrderForDeliveryBooking(tenantId, booked);
    assert.equal(forBooking!.existingProviderOrderId, null, "the booking screen can book it again too");
  });

  it("the shop's switch turns it off", async () => {
    const o = await readyOrder();
    await db.execute(sql`update tenants set settings_json = coalesce(settings_json, '{}'::jsonb) || '{"delivery":{"autoDispatch":false}}'::jsonb where id = ${tenantId}`);
    assert.ok(!(await candidateIds()).includes(o));
    await db.execute(sql`update tenants set settings_json = settings_json #- '{delivery,autoDispatch}' where id = ${tenantId}`);
    assert.ok((await candidateIds()).includes(o), "on by default");
  });

  it("a BayanGo booking with no rider after 10 minutes moves to a backup, once", async () => {
    const waiting = await readyOrder();
    await bayangoBooking(waiting, { minAgo: 11 });
    const fresh = await readyOrder();
    await bayangoBooking(fresh, { minAgo: 4 });
    const withRider = await readyOrder();
    await bayangoBooking(withRider, { minAgo: 15, status: "assigned", driver: "Kuya Ben" });
    let ids = await stalledIds();
    assert.ok(ids.includes(waiting), "no rider after 11 minutes");
    assert.ok(!ids.includes(fresh), "only 4 minutes: still looking");
    assert.ok(!ids.includes(withRider), "a rider took it");
    await recordAutoDispatchAttempt({ tenantId, orderId: waiting, kind: "failover", outcome: "booked", provider: "lalamove" });
    ids = await stalledIds();
    assert.ok(!ids.includes(waiting), "never failed over twice");
  });
});
