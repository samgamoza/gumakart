/** Studio auto-posting phase 1: what can publish, when, and what blocks it at the last moment. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PUBLISH_MAX_AHEAD_MS,
  canSellerMove,
  checkDraft,
  checkPublishTime,
  checkScheduleTime,
  isEditable,
  isPermanentPublishError,
  priceSnapshot,
  retryDelayMs,
} from "./social-publish";

describe("seller transitions", () => {
  it("lets an unpublished legacy post be approved or scheduled", () => {
    assert.equal(canSellerMove(null, "approved"), true);
    assert.equal(canSellerMove(null, "scheduled"), true);
    assert.equal(canSellerMove(null, "published"), false);
  });
  it("never lets the seller mark a post published or touch one being published", () => {
    for (const from of ["approved", "scheduled", "failed", "cancelled"] as const) {
      assert.equal(canSellerMove(from, "published"), false);
      assert.equal(canSellerMove(from, "publishing"), false);
    }
    assert.equal(canSellerMove("publishing", "cancelled"), false);
    assert.equal(canSellerMove("published", "cancelled"), false);
  });
  it("allows rescheduling a failed post and un-cancelling", () => {
    assert.equal(canSellerMove("failed", "scheduled"), true);
    assert.equal(canSellerMove("cancelled", "approved"), true);
    assert.equal(canSellerMove("cancelled", "scheduled"), false);
  });
  it("locks editing while publishing and after publishing", () => {
    assert.equal(isEditable("publishing"), false);
    assert.equal(isEditable("published"), false);
    assert.equal(isEditable("scheduled"), true);
  });
});

describe("checkDraft", () => {
  const ok = { platform: "facebook" as const, kind: "photo" as const, caption: "Olive Tote ₱590", mediaUrls: ["https://x/a.jpg"] };
  it("accepts a normal photo post", () => assert.deepEqual(checkDraft(ok), []));
  it("rejects Instagram text-only posts", () => {
    assert.ok(checkDraft({ ...ok, platform: "instagram", kind: "text", mediaUrls: [] }).includes("instagram_needs_media"));
  });
  it("needs 2–10 images for a carousel", () => {
    assert.ok(checkDraft({ ...ok, kind: "carousel" }).includes("media_missing"));
    assert.ok(checkDraft({ ...ok, kind: "carousel", mediaUrls: Array(11).fill("https://x/a.jpg") }).includes("too_many_images"));
    assert.deepEqual(checkDraft({ ...ok, kind: "carousel", mediaUrls: ["https://x/a.jpg", "https://x/b.jpg"] }), []);
  });
  it("enforces Instagram's shorter caption limit", () => {
    const long = "a".repeat(2300);
    assert.deepEqual(checkDraft({ ...ok, caption: long }), []);
    assert.ok(checkDraft({ ...ok, platform: "instagram", caption: long }).includes("caption_too_long"));
  });
  it("rejects non-https links", () => {
    assert.ok(checkDraft({ ...ok, linkUrl: "http://shop" }).includes("link_invalid"));
    assert.deepEqual(checkDraft({ ...ok, linkUrl: "https://luntian.guma.one/c/OLV" }), []);
  });
});

describe("checkScheduleTime", () => {
  const now = new Date("2026-12-02T08:00:00Z");
  it("needs a couple of minutes' lead time", () => {
    assert.equal(checkScheduleTime(new Date(now.getTime() + 30_000), now), "too_soon");
    assert.equal(checkScheduleTime(new Date(now.getTime() + 5 * 60_000), now), null);
  });
  it("caps how far ahead", () => {
    assert.equal(checkScheduleTime(new Date(now.getTime() + PUBLISH_MAX_AHEAD_MS + 1), now), "too_far");
  });
  it("treats an invalid date as too soon", () => assert.equal(checkScheduleTime(new Date("nope"), now), "too_soon"));
});

describe("retries", () => {
  it("backs off 2, 8, 30 minutes", () => {
    assert.deepEqual([1, 2, 3, 9].map(retryDelayMs), [120_000, 480_000, 1_800_000, 1_800_000]);
  });
  it("doesn't retry token, permission or media errors", () => {
    for (const c of [190, 10, 200, 299, 100, 368, 2207026]) assert.equal(isPermanentPublishError(c), true, String(c));
    for (const c of [1, 2, 4, 17, 32, 613, null]) assert.equal(isPermanentPublishError(c), false, String(c));
  });
});

describe("checkPublishTime", () => {
  const tote = { id: "p1", title: "Olive Tote", active: true, inStock: true, prices: [590] };
  const approvedPrices = priceSnapshot([tote]);
  it("passes when nothing changed", () => {
    assert.equal(checkPublishTime({ productIds: ["p1"], products: [tote], approvedPrices }), null);
  });
  it("blocks deleted, hidden and sold-out products", () => {
    assert.equal(checkPublishTime({ productIds: ["p1"], products: [], approvedPrices })?.code, "product_missing");
    assert.equal(checkPublishTime({ productIds: ["p1"], products: [{ ...tote, active: false }], approvedPrices })?.code, "product_inactive");
    assert.equal(checkPublishTime({ productIds: ["p1"], products: [{ ...tote, inStock: false }], approvedPrices })?.code, "product_sold_out");
  });
  it("blocks when a price moved after approval, in either direction", () => {
    assert.equal(checkPublishTime({ productIds: ["p1"], products: [{ ...tote, prices: [650] }], approvedPrices })?.code, "price_changed");
    assert.equal(checkPublishTime({ productIds: ["p1"], products: [{ ...tote, prices: [590, 690] }], approvedPrices })?.code, "price_changed");
  });
  it("ignores price order and float noise", () => {
    const multi = { ...tote, prices: [690, 590.0000001] };
    assert.equal(checkPublishTime({ productIds: ["p1"], products: [multi], approvedPrices: { p1: [590, 690] } }), null);
  });
  it("doesn't price-check products with no snapshot (older posts) and passes posts without products", () => {
    assert.equal(checkPublishTime({ productIds: ["p1"], products: [{ ...tote, prices: [999] }], approvedPrices: {} }), null);
    assert.equal(checkPublishTime({ productIds: [], products: [], approvedPrices: {} }), null);
  });
});
