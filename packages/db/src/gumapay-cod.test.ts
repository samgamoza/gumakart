/**
 * Phase 36c (migration 0061): COD remittance reconciliation against a real database — a BayanGo
 * delivery creating an expectation without touching the order, remittance upload and re-upload, short,
 * overdue exactly once, not delivered, unknown waybills, Cash received, deleting a report, tenant scope.
 * Local Postgres only, like the other integration tests.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq, sql } from "drizzle-orm";
import { closeDb, getDb } from "./client";
import {
  deleteCodRemittanceImport,
  getCodExpectation,
  getCodReport,
  runCodReconciliation,
  saveCodRemittanceImport,
  setCodCashReceived,
  shopUsesCod,
} from "./queries/gumapay-cod";
import { applyOrderAction } from "./queries/order-lifecycle";
import {
  deliveries,
  domainEvents,
  gumapayCodExpectations,
  gumapayCodRemittanceLines,
  gumapayStatementImports,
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
const DAY = 86_400_000;

async function makeCodOrder(tenant: { id: string; prefix: string }, total: string) {
  seq += 1;
  const [o] = await db
    .insert(orders)
    .values({
      tenantId: tenant.id,
      orderNumber: `${tenant.prefix}-${String(seq).padStart(4, "0")}`,
      status: "pending_payment",
      paymentStatus: "pending",
      orderState: "open",
      paymentState: "cod_due",
      fulfillmentState: "unfulfilled",
      paymentMethod: "cod",
      subtotal: total,
      total,
      accessToken: randomUUID(),
      deliveryType: "delivery",
    } as typeof orders.$inferInsert)
    .returning();
  return o!;
}

/** Books and delivers through the real order action, as the BayanGo webhook does. */
async function deliver(order: { id: string }, booking: { provider: "bayango" | "manual"; tracking?: string | null; providerOrderId?: string | null }) {
  await db.insert(deliveries).values({
    orderId: order.id,
    provider: booking.provider,
    providerOrderId: booking.providerOrderId ?? null,
    trackingNumber: booking.tracking ?? null,
    status: "delivered",
    bookedAt: new Date(),
  });
  await applyOrderAction({ orderId: order.id, action: { type: "fulfillment_update", to: "booked" }, source: "courier" });
  const res = await applyOrderAction({ orderId: order.id, action: { type: "fulfillment_update", to: "delivered" }, source: "courier" });
  assert.equal(res.after.fulfillmentState, "delivered");
}

let fileNo = 0;
async function upload(tenantId: string, courier: string, lines: Array<{ waybill: string; collected: number; fees?: number; reference?: string | null }>, now = new Date()) {
  fileNo += 1;
  return saveCodRemittanceImport({
    tenantId,
    userId: null,
    courier,
    fileName: `remit-${fileNo}.csv`,
    fileSha256: randomUUID().replace(/-/g, "").padEnd(64, "0"),
    columnMap: { headers: ["Waybill", "COD"], map: { waybill: "Waybill", codAmount: "COD", amountStyle: "auto" } },
    result: {
      lines: lines.map((l, i) => ({
        row: i + 2,
        waybill: l.waybill,
        collectedCentavos: l.collected,
        feesCentavos: l.fees ?? 0,
        netCentavos: l.collected - (l.fees ?? 0),
        remittedAt: now,
        reference: l.reference ?? null,
      })),
      rowsRead: lines.length,
      skipped: [],
      periodStart: now,
      periodEnd: now,
    },
    now,
  });
}

async function orderSnapshot(orderId: string) {
  const [o] = await db.select().from(orders).where(eq(orders.id, orderId));
  const pays = await db.select().from(paymentTransactions).where(eq(paymentTransactions.orderId, orderId));
  return { paymentState: o!.paymentState, orderState: o!.orderState, fulfillmentState: o!.fulfillmentState, paidAt: o!.paidAt?.toISOString() ?? null, pays: pays.map((p) => `${p.id}:${p.status}:${p.amount}`).sort() };
}

before(async () => {
  for (const [t, label] of [[shop, "a"], [other, "b"]] as const) {
    const slug = `cod${label}${run}`;
    const [row] = await db
      .insert(tenants)
      .values({ slug, name: `GumaPay COD ${label}`, status: "active", subscriptionPlan: "pro_live", settingsJson: {} })
      .returning();
    t.id = row!.id;
    t.prefix = slug.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
  }
});

after(async () => {
  for (const t of [shop, other]) {
    const orderIds = db.select({ id: orders.id }).from(orders).where(eq(orders.tenantId, t.id));
    await db.delete(gumapayCodExpectations).where(eq(gumapayCodExpectations.tenantId, t.id));
    await db.delete(gumapayCodRemittanceLines).where(eq(gumapayCodRemittanceLines.tenantId, t.id));
    await db.delete(gumapayStatementImports).where(eq(gumapayStatementImports.tenantId, t.id));
    await db.delete(domainEvents).where(eq(domainEvents.tenantId, t.id));
    await db.delete(walletLedgerEntries).where(eq(walletLedgerEntries.tenantId, t.id));
    await db.delete(tenantWallets).where(eq(tenantWallets.tenantId, t.id));
    await db.delete(paymentTransactions).where(eq(paymentTransactions.tenantId, t.id));
    await db.delete(deliveries).where(sql`${deliveries.orderId} in ${orderIds}`);
    await db.delete(orderStatusHistory).where(sql`${orderStatusHistory.orderId} in ${orderIds}`);
    await db.delete(orders).where(eq(orders.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.id, t.id));
  }
  await closeDb();
});

describe("GumaPay COD remittance (36c)", () => {
  it("a BayanGo delivery makes an expectation and leaves the order exactly as delivery left it", async () => {
    const o = await makeCodOrder(shop, "890.00");
    await deliver(o, { provider: "bayango", providerOrderId: "BG-2026-000123" });
    const before = await orderSnapshot(o.id);
    assert.equal(before.paymentState, "paid", "delivered COD is paid, as today");

    const res = await runCodReconciliation(shop.id);
    assert.equal(res.created, 1);
    const e = await getCodExpectation(shop.id, o.id);
    assert.ok(e);
    assert.equal(e.status, "expected");
    assert.equal(e.courier, "bayango");
    assert.equal(e.waybill, "BG2026000123");
    assert.equal(e.expectedAmount, "890.00");
    assert.deepEqual(await orderSnapshot(o.id), before, "36c never changes the order or its payment rows");

    const again = await runCodReconciliation(shop.id);
    assert.equal(again.created, 0);
    assert.equal(again.changed, false, "a second run writes nothing");
  });

  it("a remittance line remits the parcel, fees apart; re-uploading the same parcels changes nothing", async () => {
    const o = await makeCodOrder(shop, "1250.00");
    await deliver(o, { provider: "bayango", providerOrderId: "BG2026000200" });
    await runCodReconciliation(shop.id);
    const before = await orderSnapshot(o.id);

    const first = await upload(shop.id, "bayango", [{ waybill: "BG2026000200", collected: 125_000, fees: 4_500 }]);
    assert.ok(first.ok);
    assert.equal(first.rowsSaved, 1);
    const e = await getCodExpectation(shop.id, o.id);
    assert.equal(e!.status, "remitted");
    assert.equal(e!.remittedAmount, "1250.00");
    assert.equal(e!.feesAmount, "45.00");
    assert.equal(e!.source, "file");

    const second = await upload(shop.id, "bayango", [{ waybill: "BG2026000200", collected: 125_000, fees: 4_500 }]);
    assert.ok(second.ok);
    assert.equal(second.rowsSaved, 0);
    assert.equal(second.rowsDuplicate, 1);
    assert.deepEqual(await getCodExpectation(shop.id, o.id), e, "the parcel is unchanged");
    assert.deepEqual(await orderSnapshot(o.id), before);
  });

  it("collected less than the COD amount → short", async () => {
    const o = await makeCodOrder(shop, "500.00");
    await deliver(o, { provider: "bayango", providerOrderId: "BG2026000300" });
    await runCodReconciliation(shop.id);
    await upload(shop.id, "bayango", [{ waybill: "BG2026000300", collected: 45_000 }]);
    const e = await getCodExpectation(shop.id, o.id);
    assert.equal(e!.status, "short");
    const report = await getCodReport(shop.id, { from: new Date(Date.now() - DAY), to: new Date(Date.now() + DAY) });
    const row = report.rows.find((r) => r.orderId === o.id)!;
    assert.equal(row.shortCentavos, 5_000);
  });

  it("past the window with nothing remitted → overdue exactly once", async () => {
    const o = await makeCodOrder(shop, "300.00");
    await deliver(o, { provider: "bayango", providerOrderId: "BG2026000400" });
    await runCodReconciliation(shop.id);
    const later = new Date(Date.now() + 8 * DAY);
    const first = await runCodReconciliation(shop.id, later);
    assert.ok(first.becameOverdue >= 1);
    const e1 = await getCodExpectation(shop.id, o.id);
    assert.equal(e1!.status, "overdue");
    assert.ok(e1!.overdueAt);

    const second = await runCodReconciliation(shop.id, new Date(later.getTime() + DAY));
    assert.equal(second.becameOverdue, 0);
    const e2 = await getCodExpectation(shop.id, o.id);
    assert.equal(e2!.overdueAt!.toISOString(), e1!.overdueAt!.toISOString(), "overdue_at is set once");
  });

  it("a returned parcel is not due, and its remittance line goes to review", async () => {
    const o = await makeCodOrder(shop, "700.00");
    await deliver(o, { provider: "bayango", providerOrderId: "BG2026000500" });
    await runCodReconciliation(shop.id);
    // tenant-scope: test — simulate the parcel coming back after the delivery scan.
    await db.update(orders).set({ fulfillmentState: "returned" }).where(eq(orders.id, o.id));
    await upload(shop.id, "bayango", [{ waybill: "BG2026000500", collected: 70_000 }]);
    const e = await getCodExpectation(shop.id, o.id);
    assert.equal(e!.status, "not_due");
    const [line] = await db.select().from(gumapayCodRemittanceLines).where(eq(gumapayCodRemittanceLines.waybill, "BG2026000500"));
    assert.equal(line!.status, "not_due");
    const report = await getCodReport(shop.id, { from: new Date(Date.now() - DAY), to: new Date(Date.now() + DAY) });
    assert.ok(report.review.some((r) => r.id === line!.id && r.status === "not_due"));
  });

  it("a waybill that matches no parcel is unknown, and another shop's line never matches", async () => {
    const mine = await makeCodOrder(shop, "400.00");
    await deliver(mine, { provider: "bayango", providerOrderId: "BG2026000600" });
    await runCodReconciliation(shop.id);
    await upload(other.id, "bayango", [{ waybill: "BG2026000600", collected: 40_000 }]);
    assert.equal((await getCodExpectation(shop.id, mine.id))!.status, "expected", "other shop's file doesn't touch my parcel");
    const [line] = await db.select().from(gumapayCodRemittanceLines).where(eq(gumapayCodRemittanceLines.tenantId, other.id));
    assert.equal(line!.status, "unknown");
    assert.equal(line!.orderId, null);
    assert.equal((await getCodReport(other.id, { from: new Date(0), to: new Date(Date.now() + DAY) })).rows.length, 0);
  });

  it("own rider: Cash received counts as remitted, Undo takes it back", async () => {
    const o = await makeCodOrder(shop, "650.00");
    await deliver(o, { provider: "manual" });
    await runCodReconciliation(shop.id);
    assert.equal((await getCodExpectation(shop.id, o.id))!.courier, null);
    const before = await orderSnapshot(o.id);

    const got = await setCodCashReceived({ tenantId: shop.id, orderId: o.id, actorId: null, received: true });
    assert.deepEqual(got, { ok: true, status: "remitted" });
    const e = await getCodExpectation(shop.id, o.id);
    assert.equal(e!.source, "seller");
    assert.ok(e!.sellerReceivedAt);

    const undone = await setCodCashReceived({ tenantId: shop.id, orderId: o.id, actorId: null, received: false });
    assert.deepEqual(undone, { ok: true, status: "expected" });
    assert.deepEqual(await orderSnapshot(o.id), before, "Cash received never changes the order");

    const wrongShop = await setCodCashReceived({ tenantId: other.id, orderId: o.id, actorId: null, received: true });
    assert.equal(wrongShop.ok, false);
  });

  it("deleting a remittance report puts its parcels back", async () => {
    const o = await makeCodOrder(shop, "200.00");
    await deliver(o, { provider: "bayango", providerOrderId: "BG2026000700" });
    await runCodReconciliation(shop.id);
    const up = await upload(shop.id, "bayango", [{ waybill: "BG2026000700", collected: 20_000 }]);
    assert.ok(up.ok);
    assert.equal((await getCodExpectation(shop.id, o.id))!.status, "remitted");
    const del = await deleteCodRemittanceImport({ tenantId: shop.id, importId: up.importId, userId: null });
    assert.deepEqual(del, { ok: true, linesDeleted: 1 });
    const e = await getCodExpectation(shop.id, o.id);
    assert.equal(e!.status, "expected");
    assert.equal(e!.remittanceLineId, null);
    assert.equal((await deleteCodRemittanceImport({ tenantId: other.id, importId: up.importId, userId: null })).ok, false);
  });

  it("shops without COD orders see no COD section", async () => {
    assert.equal(await shopUsesCod(shop.id), true);
    const [fresh] = await db
      .insert(tenants)
      .values({ slug: `codc${run}`, name: "No COD", status: "active", subscriptionPlan: "pro_live", settingsJson: {} })
      .returning();
    try {
      assert.equal(await shopUsesCod(fresh!.id), false);
    } finally {
      await db.delete(tenants).where(eq(tenants.id, fresh!.id));
    }
  });
});
