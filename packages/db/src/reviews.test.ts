/**
 * Phase 23 — verified product reviews (local Postgres only).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { closeDb, customers, domainEvents, getDb, messageLog, orderItems, orders, orderStatusHistory, productReviews, products, productVariants, reviewPrompts, tenants } from "./index";
import { applyOrderAction } from "./queries/order-lifecycle";
import {
  getProductRatingSummaries,
  getReviewableItems,
  getShopReviewHighlights,
  getTenantReviewStats,
  listProductReviews,
  listReviewEmailCandidates,
  listReviewRequestCandidates,
  listReportedReviews,
  listTenantReviews,
  replyToReview,
  reportReview,
  resolveReviewReport,
  reviewDisplayName,
  reviewEligibility,
  setReviewHidden,
  submitReview,
} from "./queries/reviews";

const url = process.env.DATABASE_URL ?? "";
if (/neon\.tech|neon\.database|amazonaws|supabase|render\.com/i.test(url)) throw new Error("Refusing to run against a hosted database.");

const db = getDb();
const run = randomUUID().slice(0, 6);
let tenantId = "";
let otherTenant = "";
const productId: Record<string, string> = {};

async function order(state: { orderState?: string; fulfillmentState?: string; daysAgo?: number }, keys: string[], tenant = tenantId) {
  const [o] = await db
    .insert(orders)
    .values({
      tenantId: tenant,
      orderNumber: `REV-${run}-${randomUUID().slice(0, 6)}`,
      status: "paid",
      paymentStatus: "paid",
      paymentState: "paid",
      paymentMethod: "gcash",
      subtotal: "100",
      total: "100",
      guestName: "ana maria reyes",
      orderState: state.orderState ?? "open",
      fulfillmentState: state.fulfillmentState ?? "delivered",
      createdAt: new Date(Date.now() - (state.daysAgo ?? 3) * 86_400_000),
    } as typeof orders.$inferInsert)
    .returning();
  const items: string[] = [];
  for (const k of keys) {
    const [i] = await db
      .insert(orderItems)
      .values({ orderId: o!.id, productId: productId[k] ?? null, titleSnapshot: k, quantity: 1, unitPrice: "100", lineTotal: "100" })
      .returning();
    items.push(i!.id);
  }
  return { orderId: o!.id, items };
}

before(async () => {
  const [t] = await db.insert(tenants).values({ slug: `test-rev-${run}`, name: "Review Shop", status: "active" }).returning();
  tenantId = t!.id;
  const [t2] = await db.insert(tenants).values({ slug: `test-rev2-${run}`, name: "Other Shop", status: "active" }).returning();
  otherTenant = t2!.id;
  for (const k of ["mug", "tote"]) {
    const [p] = await db.insert(products).values({ tenantId, title: `Item ${k}`, slug: `${k}-${run}`, status: "active", basePrice: "100" }).returning();
    productId[k] = p!.id;
    await db.insert(productVariants).values({ productId: p!.id, title: "Default", price: "100", stockQty: 5 });
  }
});

after(async () => {
  for (const t of [tenantId, otherTenant]) {
    await db.delete(customers).where(eq(customers.tenantId, t));
    await db.delete(productReviews).where(eq(productReviews.tenantId, t));
    await db.delete(messageLog).where(eq(messageLog.tenantId, t));
    await db.delete(reviewPrompts).where(eq(reviewPrompts.tenantId, t));
    const ids = (await db.select({ id: orders.id }).from(orders).where(eq(orders.tenantId, t))).map((r) => r.id);
    if (ids.length) await db.delete(orderItems).where(inArray(orderItems.orderId, ids));
    if (ids.length) await db.delete(orderStatusHistory).where(inArray(orderStatusHistory.orderId, ids));
    await db.delete(domainEvents).where(eq(domainEvents.tenantId, t));
    await db.delete(orders).where(eq(orders.tenantId, t));
  }
  await db.delete(productVariants).where(inArray(productVariants.productId, Object.values(productId)));
  await db.delete(products).where(eq(products.tenantId, tenantId));
  await db.delete(tenants).where(inArray(tenants.id, [tenantId, otherTenant]));
  await closeDb();
});

describe("review rules (pure)", () => {
  it("shown names never include the full surname", () => {
    assert.equal(reviewDisplayName("ana maria reyes"), "Ana R.");
    assert.equal(reviewDisplayName("Bea"), "Bea");
    assert.equal(reviewDisplayName("  "), "Buyer");
    assert.equal(reviewDisplayName(null), "Buyer");
    assert.equal(reviewDisplayName("Walk-in"), "Buyer");
  });
  it("only delivered or completed, not cancelled, within 120 days", () => {
    const now = new Date();
    assert.equal(reviewEligibility({ orderState: "open", fulfillmentState: "delivered", createdAt: now }).ok, true);
    assert.equal(reviewEligibility({ orderState: "completed", fulfillmentState: "unfulfilled", createdAt: now }).ok, true, "pickup completed");
    assert.equal(reviewEligibility({ orderState: "open", fulfillmentState: "out_for_delivery", createdAt: now }).ok, false);
    assert.equal(reviewEligibility({ orderState: "cancelled", fulfillmentState: "delivered", createdAt: now }).ok, false);
    assert.equal(reviewEligibility({ orderState: "completed", fulfillmentState: "delivered", createdAt: new Date(now.getTime() - 121 * 86_400_000) }).ok, false);
  });
});

describe("reviews (database)", () => {
  let reviewId = "";
  it("a delivered order's items can be rated once each", async () => {
    const o = await order({}, ["mug", "tote"]);
    const before = await getReviewableItems(o.orderId);
    assert.equal(before.eligible, true);
    assert.equal(before.items.length, 2);
    const r = await submitReview({ orderId: o.orderId, orderItemId: o.items[0]!, rating: 5, body: "  Ganda!  ", photos: ["/uploads/reviews/a.webp", "b", "c", "d"] });
    reviewId = r.id;
    await assert.rejects(submitReview({ orderId: o.orderId, orderItemId: o.items[0]!, rating: 1 }), /already rated/);
    const after = await getReviewableItems(o.orderId);
    assert.equal(after.items.find((i) => i.orderItemId === o.items[0])?.review?.rating, 5);
    assert.equal(after.items.find((i) => i.orderItemId === o.items[0])?.review?.photos.length, 3, "max 3 photos");
    await submitReview({ orderId: o.orderId, orderItemId: o.items[1]!, rating: 2, body: "Late" });
  });

  it("not-yet-delivered, cancelled and other-order items are refused", async () => {
    const shipping = await order({ fulfillmentState: "out_for_delivery" }, ["mug"]);
    await assert.rejects(submitReview({ orderId: shipping.orderId, orderItemId: shipping.items[0]!, rating: 5 }), /once the order is delivered/);
    const cancelled = await order({ orderState: "cancelled" }, ["mug"]);
    await assert.rejects(submitReview({ orderId: cancelled.orderId, orderItemId: cancelled.items[0]!, rating: 5 }), /cancelled/);
    const other = await order({}, ["mug"]);
    await assert.rejects(submitReview({ orderId: shipping.orderId, orderItemId: other.items[0]!, rating: 5 }), /isn't on this order/);
    await assert.rejects(submitReview({ orderId: other.orderId, orderItemId: other.items[0]!, rating: 9 }), /1 to 5/);
  });

  it("storefront numbers come from published reviews only", async () => {
    let s = await getProductRatingSummaries(tenantId);
    assert.deepEqual(s.get(productId.mug!), { average: 5, count: 1 });
    assert.deepEqual(s.get(productId.tote!), { average: 2, count: 1 });
    const list = await listTenantReviews(tenantId, "low");
    await setReviewHidden(tenantId, list[0]!.id, true, "Courier issue, not the product");
    s = await getProductRatingSummaries(tenantId);
    assert.equal(s.get(productId.tote!), undefined, "hidden reviews don't count");
    await assert.rejects(setReviewHidden(tenantId, list[0]!.id, true, ""), /Say why/);
    const shop = await getShopReviewHighlights(tenantId);
    assert.deepEqual(shop.rating, { average: 5, count: 1 });
    assert.equal(shop.photoReviews.length, 1);
    assert.equal(shop.photoReviews[0]?.buyerName, "Ana R.");
  });

  it("seller replies; other shops can't touch the review", async () => {
    await replyToReview(tenantId, reviewId, "Salamat po!");
    assert.equal((await listProductReviews(tenantId, productId.mug!))[0]?.sellerReply, "Salamat po!");
    await assert.rejects(replyToReview(otherTenant, reviewId, "hi"), /not found/);
    const stats = await getTenantReviewStats(tenantId);
    assert.equal(stats.count, 1);
    assert.equal(stats.needsReply, 0);
  });

  it("report → ops removes it for good", async () => {
    await reportReview(tenantId, reviewId, "Has the buyer's phone number");
    await assert.rejects(reportReview(tenantId, reviewId, "again"), /Already reported/);
    const queue = await listReportedReviews("open");
    assert.ok(queue.some((r) => r.id === reviewId && r.tenantName === "Review Shop"));
    await resolveReviewReport(reviewId, "removed");
    await assert.rejects(resolveReviewReport(reviewId, "kept"), /already decided/);
    await assert.rejects(setReviewHidden(tenantId, reviewId, false), /can't be shown again/);
    assert.equal((await listProductReviews(tenantId, productId.mug!)).length, 0);
  });
});

describe("review request candidates", () => {
  it("on by default (shop can turn it off), buyers who said yes, 2–14 days after, no review yet", async () => {
    const phone = `0917${String(Date.now()).slice(-7)}`;
    const o = await order({ orderState: "completed", daysAgo: 3 }, ["mug"]);
    await db.update(orders).set({ guestPhone: phone, completedAt: new Date(Date.now() - 3 * 86_400_000) } as never).where(eq(orders.id, o.orderId));
    await db.insert(customers).values({ tenantId, phone: `+63${phone.slice(1)}`, name: "Ana", smsMarketingOptIn: true });
    let ids = await listReviewRequestCandidates();
    assert.ok(ids.includes(o.orderId), "on by default since Dec 2026");
    await db.update(tenants).set({ settingsJson: { automations: { review_request: false } } } as never).where(eq(tenants.id, tenantId));
    ids = await listReviewRequestCandidates();
    assert.ok(!ids.includes(o.orderId), "the shop turned it off");
    await db.update(tenants).set({ settingsJson: {} } as never).where(eq(tenants.id, tenantId));
    await submitReview({ orderId: o.orderId, orderItemId: o.items[0]!, rating: 4 });
    ids = await listReviewRequestCandidates();
    assert.ok(!ids.includes(o.orderId), "already reviewed");
  });
});

describe("review asks on every delivery (Dec 2026)", () => {
  it("delivering an order, by any source, schedules exactly one review ask", async () => {
    const o = await order({ orderState: "open", fulfillmentState: "out_for_delivery", daysAgo: 0 }, ["mug"]);
    await applyOrderAction({ orderId: o.orderId, tenantId, action: { type: "fulfillment_update", to: "delivered" }, source: "seller" });
    const rows = await db.select().from(reviewPrompts).where(eq(reviewPrompts.orderId, o.orderId));
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.status, "scheduled");
    const waitMs = rows[0]!.dueAt.getTime() - Date.now();
    assert.ok(waitMs > 100 * 60_000 && waitMs <= 2 * 3_600_000 + 60_000, `asks about 2 h later (${Math.round(waitMs / 60_000)} min)`);
  });

  it("emails buyers who gave an email, any plan, 1–14 days after, once, never after a review or chat ask", async () => {
    const o = await order({ orderState: "completed", daysAgo: 2 }, ["tote"]);
    const set = (v: Record<string, unknown>) => db.update(orders).set(v as never).where(eq(orders.id, o.orderId));
    await set({ guestEmail: "ana@example.test", completedAt: new Date(Date.now() - 2 * 86_400_000) });
    assert.ok((await listReviewEmailCandidates()).includes(o.orderId), "free plan, delivered 2 days ago");

    await set({ completedAt: new Date(Date.now() - 3 * 3_600_000) });
    assert.ok(!(await listReviewEmailCandidates()).includes(o.orderId), "not on the same day");
    await set({ completedAt: new Date(Date.now() - 20 * 86_400_000) });
    assert.ok(!(await listReviewEmailCandidates()).includes(o.orderId), "not after 14 days");
    await set({ completedAt: new Date(Date.now() - 2 * 86_400_000), guestEmail: null });
    assert.ok(!(await listReviewEmailCandidates()).includes(o.orderId), "no email, no ask");
    await set({ guestEmail: "ana@example.test" });

    await db.update(tenants).set({ settingsJson: { automations: { review_email: false } } } as never).where(eq(tenants.id, tenantId));
    assert.ok(!(await listReviewEmailCandidates()).includes(o.orderId), "the shop turned review emails off");
    await db.update(tenants).set({ settingsJson: { automations: { email_copies: false } } } as never).where(eq(tenants.id, tenantId));
    assert.ok(!(await listReviewEmailCandidates()).includes(o.orderId), "the shop turned all buyer emails off");
    await db.update(tenants).set({ settingsJson: {} } as never).where(eq(tenants.id, tenantId));

    await db.insert(reviewPrompts).values({ tenantId, orderId: o.orderId, dueAt: new Date(), status: "sent" }).onConflictDoNothing();
    await db.update(reviewPrompts).set({ status: "sent" }).where(eq(reviewPrompts.orderId, o.orderId));
    assert.ok(!(await listReviewEmailCandidates()).includes(o.orderId), "already asked in chat");
    await db.update(reviewPrompts).set({ status: "skipped", skipReason: "no_chat" }).where(eq(reviewPrompts.orderId, o.orderId));
    assert.ok((await listReviewEmailCandidates()).includes(o.orderId), "a skipped chat ask doesn't block the email");

    await db.insert(messageLog).values({ tenantId, orderId: o.orderId, channel: "email", recipient: "ana@example.test", recipe: "email_review_request", entityId: o.orderId, step: 0, idempotencyKey: `email_review_request:${o.orderId}:0`, status: "sent", body: "x" } as never);
    assert.ok(!(await listReviewEmailCandidates()).includes(o.orderId), "emailed once already");
    assert.ok(!(await listReviewRequestCandidates()).includes(o.orderId), "and no text after an email ask");
  });
});
