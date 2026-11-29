/**
 * Parcel tracking Phase 1 — shipment ownership, webhook replay, out-of-order events, waybill
 * correction (local Postgres only; run with test:integration after migration 0052).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { closeDb, getDb, orders, shipmentEvents, shipments, tenants } from "./index";
import {
  PROVIDER_NOT_CONFIGURED,
  ShipmentError,
  applyTrackingEvents,
  listRegistrationQueue,
  listShipmentExceptions,
  listShipmentsToRefresh,
  liveTrackedWaybills,
  requeueNotConfiguredRegistrations,
  correctStandaloneShipment,
  createStandaloneShipment,
  getPublicShipmentByToken,
  getShipmentForTenant,
  listShipmentsForTenant,
  recordRegistrationOutcome,
  retryShipmentRegistration,
  saveOrderShipment,
} from "./queries/shipments";
import { shipmentException, type TrackingEventInput } from "./types/parcel-tracking";

const url = process.env.DATABASE_URL ?? "";
if (/neon\.tech|neon\.database|amazonaws|supabase|render\.com/i.test(url)) throw new Error("Refusing to run against a hosted database.");

const db = getDb();
const run = randomUUID().slice(0, 6);
let shopA = "";
let shopB = "";
let orderA = "";

const ev = (iso: string, status: TrackingEventInput["status"], description: string): TrackingEventInput => ({ occurredAt: new Date(iso), status, rawStatus: null, description, location: "Pasig" });
const pickup = ev("2026-11-20T09:00:00Z", "in_transit", "Picked up");
const ofd = ev("2026-11-22T01:00:00Z", "out_for_delivery", "Out for delivery");
const delivered = ev("2026-11-22T06:00:00Z", "delivered", "Delivered, received by JUAN DELA CRUZ 09171234567");
const lateHub = ev("2026-11-21T12:00:00Z", "in_transit", "Arrived at hub");

before(async () => {
  const [a] = await db.insert(tenants).values({ slug: `test-shp-a-${run}`, name: "Shop A", status: "active" }).returning();
  const [b] = await db.insert(tenants).values({ slug: `test-shp-b-${run}`, name: "Shop B", status: "active" }).returning();
  shopA = a!.id;
  shopB = b!.id;
  const [o] = await db
    .insert(orders)
    .values({ tenantId: shopA, orderNumber: `SHP-${run}`, status: "paid", paymentStatus: "paid", paymentState: "paid", paymentMethod: "gcash", subtotal: "100", total: "100", deliveryType: "delivery", guestName: "Ana Buyer", guestPhone: "09171112222", deliveryAddressJson: { line1: "12 Secret St" } } as typeof orders.$inferInsert)
    .returning();
  orderA = o!.id;
});

after(async () => {
  const ids = (await db.select({ id: shipments.id }).from(shipments).where(inArray(shipments.tenantId, [shopA, shopB]))).map((r) => r.id);
  if (ids.length) await db.delete(shipmentEvents).where(inArray(shipmentEvents.shipmentId, ids));
  await db.delete(shipments).where(inArray(shipments.tenantId, [shopA, shopB]));
  await db.delete(orders).where(eq(orders.tenantId, shopA));
  await db.delete(tenants).where(inArray(tenants.id, [shopA, shopB]));
  await closeDb();
});

async function markRegistered(id: string, tenantId: string) {
  await recordRegistrationOutcome({ id, tenantId, result: "registered", carrier: 100240, attempts: 0 });
}

describe("ownership", () => {
  it("one shop can't attach a waybill to another shop's order", async () => {
    await assert.rejects(saveOrderShipment({ tenantId: shopB, orderId: orderA, courierCode: "jnt_ph", trackingNumber: "JT0000000001" }), (e) => e instanceof ShipmentError && e.status === 404);
  });

  it("another shop can't read, retry or correct a parcel", async () => {
    const { shipment } = await createStandaloneShipment({ tenantId: shopA, courierCode: "lbc", trackingNumber: "LBC1234567", sellerReference: "Private note" });
    assert.equal(await getShipmentForTenant(shopB, shipment.id), null);
    assert.equal((await listShipmentsForTenant(shopB)).some((s) => s.id === shipment.id), false);
    await assert.rejects(retryShipmentRegistration(shopB, shipment.id), (e) => e instanceof ShipmentError && e.status === 404);
    await assert.rejects(correctStandaloneShipment({ tenantId: shopB, shipmentId: shipment.id, courierCode: "lbc", trackingNumber: "LBC7654321" }), (e) => e instanceof ShipmentError && e.status === 404);
  });
});

describe("order parcel: save, replay, out-of-order, correction", () => {
  let first = "";

  it("saving the same waybill twice gives one parcel", async () => {
    const a = await saveOrderShipment({ tenantId: shopA, orderId: orderA, courierCode: "jnt_ph", trackingNumber: "jt 0012 3456 7890" });
    const b = await saveOrderShipment({ tenantId: shopA, orderId: orderA, courierCode: "jnt_ph", trackingNumber: "JT001234567890" });
    assert.equal(a.created, true);
    assert.equal(b.created, false);
    assert.equal(a.shipment.id, b.shipment.id);
    assert.equal(a.shipment.registrationState, "pending");
    first = a.shipment.id;
    await markRegistered(first, shopA);
  });

  it("replayed and out-of-order pushes leave one timeline and the right status", async () => {
    await applyTrackingEvents({ number: "JT001234567890", carrier: 100240, events: [delivered, pickup], source: "webhook" });
    await applyTrackingEvents({ number: "JT001234567890", carrier: 100240, events: [ofd, lateHub, delivered, pickup], source: "webhook" });
    const again = await applyTrackingEvents({ number: "JT001234567890", carrier: 100240, events: [ofd, lateHub, delivered, pickup], source: "webhook" });
    assert.equal(again.inserted, 0, "a full replay inserts nothing");
    const s = await getShipmentForTenant(shopA, first);
    assert.equal(s?.events.length, 4);
    assert.equal(s?.deliveryStatus, "delivered", "a late in-transit scan never overwrites delivered");
    assert.equal(s?.lastScanAt?.toISOString(), delivered.occurredAt.toISOString());
  });

  it("the public page hides buyer details and signer data", async () => {
    const row = (await db.select().from(shipments).where(eq(shipments.id, first)))[0]!;
    const view = await getPublicShipmentByToken(row.publicToken);
    assert.ok(view);
    const text = JSON.stringify(view);
    for (const secret of ["Ana Buyer", "09171112222", "12 Secret St", "JUAN DELA CRUZ", "09171234567", `SHP-${run}`]) assert.equal(text.includes(secret), false, secret);
    assert.equal(view.status, "delivered");
    assert.equal(await getPublicShipmentByToken("not-a-real-token-at-all-xx"), null);
  });

  it("a corrected waybill replaces the parcel; late events for the old one are ignored", async () => {
    const corrected = await saveOrderShipment({ tenantId: shopA, orderId: orderA, courierCode: "jnt_ph", trackingNumber: "JT009999999999" });
    assert.equal(corrected.created, true);
    assert.equal(corrected.replacedId, first);
    const old = (await db.select().from(shipments).where(eq(shipments.id, first)))[0]!;
    assert.ok(old.replacedAt);
    assert.equal(old.replacedById, corrected.shipment.id);
    assert.equal(old.stopPending, true, "the provider is told to stop tracking the old number");

    const late = await applyTrackingEvents({ number: "JT001234567890", carrier: 100240, events: [ev("2026-11-23T00:00:00Z", "returned", "Returned")], source: "webhook" });
    assert.equal(late.matched, 0);
    const fresh = await getShipmentForTenant(shopA, corrected.shipment.id);
    assert.equal(fresh?.deliveryStatus, "awaiting_first_scan");
    assert.equal(fresh?.events.length, 0);

    // The old link follows to the new parcel.
    const oldView = await getPublicShipmentByToken(old.publicToken);
    assert.equal(oldView?.trackingNumber, "JT009999999999");
    assert.equal(oldView?.replaced, true);
  });
});

describe("registration retry", () => {
  it("a failed registration can be retried on the same parcel, and stays visible until then", async () => {
    const { shipment } = await createStandaloneShipment({ tenantId: shopA, courierCode: "flash_ph", trackingNumber: "FLASH12345678" });
    await recordRegistrationOutcome({ id: shipment.id, tenantId: shopA, result: "failed", error: "Format invalid", attempts: 0 });
    const failed = (await listShipmentsForTenant(shopA, { exceptionsOnly: true })).find((s) => s.id === shipment.id);
    assert.equal(failed?.exception?.kind, "registration_failed");
    assert.equal(failed?.registrationError, "Format invalid");
    const retried = await retryShipmentRegistration(shopA, shipment.id);
    assert.equal(retried.id, shipment.id);
    assert.equal(retried.registrationState, "pending");
    assert.equal(retried.publicToken, shipment.publicToken, "same link");
    const dupe = await createStandaloneShipment({ tenantId: shopA, courierCode: "flash_ph", trackingNumber: "FLASH 1234 5678" });
    assert.equal(dupe.created, false);
    assert.equal(dupe.shipment.id, shipment.id);
  });

  it("couriers without automatic tracking are 'unsupported', not failed", async () => {
    const { shipment } = await createStandaloneShipment({ tenantId: shopA, courierCode: "other", trackingNumber: "OWN123456" });
    assert.equal(shipment.registrationState, "unsupported");
    await assert.rejects(retryShipmentRegistration(shopA, shipment.id), ShipmentError);
  });
});

async function newOrder(n: string, extra: Partial<typeof orders.$inferInsert> = {}) {
  const [o] = await db
    .insert(orders)
    .values({ tenantId: shopA, orderNumber: `${n}-${run}`, status: "paid", paymentStatus: "paid", paymentState: "paid", paymentMethod: "gcash", subtotal: "100", total: "100", deliveryType: "delivery", ...extra } as typeof orders.$inferInsert)
    .returning();
  return o!.id;
}

describe("review fixes", () => {
  it("one waybill on two orders (one parcel, two orders): both live, the second adopts the first's scans, one push updates both", async () => {
    const o1 = await newOrder("CMB1");
    const o2 = await newOrder("CMB2");
    const a = await saveOrderShipment({ tenantId: shopA, orderId: o1, courierCode: "jnt_ph", trackingNumber: "JTCOMBINED0001" });
    await markRegistered(a.shipment.id, shopA);
    await applyTrackingEvents({ number: "JTCOMBINED0001", carrier: 100240, events: [pickup], source: "fixture" });
    const b = await saveOrderShipment({ tenantId: shopA, orderId: o2, courierCode: "jnt_ph", trackingNumber: "JTCOMBINED0001" });
    assert.equal(b.created, true);
    assert.notEqual(b.shipment.id, a.shipment.id);
    assert.equal(b.shipment.registrationState, "registered", "no second registration");
    assert.equal(b.shipment.deliveryStatus, "in_transit", "scans copied from the twin");
    const push = await applyTrackingEvents({ number: "JTCOMBINED0001", carrier: 100240, events: [pickup, delivered], source: "fixture" });
    assert.equal(push.matched, 2);
    for (const id of [a.shipment.id, b.shipment.id]) assert.equal((await getShipmentForTenant(shopA, id))?.deliveryStatus, "delivered");
  });

  it("a real duplicate gives a clear message, not a database error", async () => {
    const o = await newOrder("DUP");
    await saveOrderShipment({ tenantId: shopA, orderId: o, courierCode: "lbc", trackingNumber: "LBCDUP00001" });
    await createStandaloneShipment({ tenantId: shopA, courierCode: "lbc", trackingNumber: "LBCSTAND0001" });
    const other = await createStandaloneShipment({ tenantId: shopA, courierCode: "lbc", trackingNumber: "LBCSTAND0003" });
    // Correcting one standalone parcel to another live standalone parcel's waybill.
    await assert.rejects(
      correctStandaloneShipment({ tenantId: shopA, shipmentId: other.shipment.id, courierCode: "lbc", trackingNumber: "LBCSTAND0001" }),
      (e) => e instanceof ShipmentError && e.status === 409 && /already saved/.test(e.message)
    );
    // The failed correction left the original parcel live and unchanged.
    assert.equal((await getShipmentForTenant(shopA, other.shipment.id))?.trackingNumber, "LBCSTAND0003");
  });

  it("saved without a provider key: pending, not in Needs attention, re-queued once the key exists", async () => {
    const { shipment } = await createStandaloneShipment({ tenantId: shopA, courierCode: "jnt_ph", trackingNumber: "JTNOKEY000001" });
    await recordRegistrationOutcome({ id: shipment.id, tenantId: shopA, result: "not_configured", attempts: 0 });
    await db.update(shipments).set({ createdAt: new Date(Date.now() - 3 * 86_400_000) }).where(eq(shipments.id, shipment.id));
    const row = (await db.select().from(shipments).where(eq(shipments.id, shipment.id)))[0]!;
    assert.equal(row.registrationState, "pending");
    assert.equal(row.registrationError, PROVIDER_NOT_CONFIGURED);
    assert.equal(row.registrationAttempts, 0, "not counted as a try");
    assert.ok(row.nextAttemptAt && row.nextAttemptAt.getTime() > Date.now() + 5 * 3_600_000);
    assert.equal((await listShipmentExceptions(shopA)).some((s) => s.id === shipment.id), false);
    assert.ok((await requeueNotConfiguredRegistrations()) >= 1);
    assert.ok((await listRegistrationQueue(500)).some((q) => q.id === shipment.id));
  });

  it("Needs attention covers parcels behind the newest 200, and matches the JS rules", async () => {
    const old = await createStandaloneShipment({ tenantId: shopA, courierCode: "lbc", trackingNumber: "LBCRETURN0001" });
    await markRegistered(old.shipment.id, shopA);
    await applyTrackingEvents({ number: "LBCRETURN0001", carrier: 100240, events: [ev("2026-10-02T00:00:00Z", "returned", "Returned to sender")], source: "fixture" });
    const lost = await createStandaloneShipment({ tenantId: shopA, courierCode: "ninjavan_ph", trackingNumber: "NVLOST00001" });
    await markRegistered(lost.shipment.id, shopA);
    await applyTrackingEvents({ number: "NVLOST00001", carrier: 100240, events: [pickup, { ...ev("2026-11-21T00:00:00Z", "unknown", "Parcel lost"), rawStatus: "Exception_Lost" }], source: "fixture" });
    await db.update(shipments).set({ createdAt: new Date("2026-10-01T00:00:00Z") }).where(inArray(shipments.id, [old.shipment.id, lost.shipment.id]));
    for (let i = 0; i < 205; i++) await createStandaloneShipment({ tenantId: shopA, courierCode: "other", trackingNumber: `BULK${run}${String(i).padStart(4, "0")}` });
    const ex = await listShipmentExceptions(shopA);
    assert.equal(ex.find((s) => s.id === old.shipment.id)?.exception?.kind, "returned");
    assert.equal(ex.find((s) => s.id === lost.shipment.id)?.exception?.kind, "courier_issue");
    // SQL and JS agree for every live parcel of the shop.
    const all = await db.select().from(shipments).where(eq(shipments.tenantId, shopA));
    const now = new Date();
    const jsFlagged = all
      .filter((r) => !r.replacedAt)
      .filter((r) => shipmentException({ registrationState: r.registrationState, deliveryStatus: r.deliveryStatus, hasFirstScan: r.deliveryStatus !== "awaiting_first_scan", createdAt: r.createdAt, lastScanAt: r.lastScanAt, providerNotConfigured: r.registrationError === PROVIDER_NOT_CONFIGURED }, now))
      .map((r) => r.id)
      .sort();
    assert.deepEqual(ex.map((s) => s.id).sort(), jsFlagged);
  });

  it("a replaced waybill still live on another parcel is not stopped", async () => {
    const o = await newOrder("STOP");
    const first = await saveOrderShipment({ tenantId: shopA, orderId: o, courierCode: "flash_ph", trackingNumber: "FLASHSHARE001" });
    await markRegistered(first.shipment.id, shopA);
    await saveOrderShipment({ tenantId: shopA, orderId: o, courierCode: "flash_ph", trackingNumber: "FLASHSHARE002" });
    const again = await createStandaloneShipment({ tenantId: shopA, courierCode: "flash_ph", trackingNumber: "FLASHSHARE001" });
    await markRegistered(again.shipment.id, shopA);
    const live = await liveTrackedWaybills([{ trackingNumber: "FLASHSHARE001", providerCarrier: 100240 }]);
    assert.ok(live.has("FLASHSHARE001|100240"));
  });

  it("the refresh skips parcels quiet for more than 45 days", async () => {
    const { shipment } = await createStandaloneShipment({ tenantId: shopA, courierCode: "jnt_ph", trackingNumber: "JTQUIET000001" });
    await markRegistered(shipment.id, shopA);
    await db.update(shipments).set({ createdAt: new Date(Date.now() - 60 * 86_400_000), lastCheckedAt: null }).where(eq(shipments.id, shipment.id));
    assert.equal((await listShipmentsToRefresh(500)).some((r) => r.id === shipment.id), false);
  });

  it("public page: failed tracking is said plainly; street-level locations are cut", async () => {
    const { shipment } = await createStandaloneShipment({ tenantId: shopA, courierCode: "jnt_ph", trackingNumber: "JTPUBLIC00001" });
    await markRegistered(shipment.id, shopA);
    await applyTrackingEvents({ number: "JTPUBLIC00001", carrier: 100240, events: [{ ...ofd, location: "Blk 5 Lot 3, Brgy San Isidro, Antipolo" }], source: "fixture" });
    const view = await getPublicShipmentByToken(shipment.publicToken);
    assert.equal(view?.events[0]?.location, "Antipolo");
    await db.update(shipments).set({ registrationState: "failed" }).where(eq(shipments.id, shipment.id));
    const failed = await getPublicShipmentByToken(shipment.publicToken);
    assert.equal(failed?.trackingFailed, true);
    assert.equal(failed?.trackingPending, false);
  });
});
