import assert from "node:assert/strict";
import { test } from "node:test";
import {
  abandonedCheckoutSms,
  backInStockSms,
  deliveredSms,
  isQuietHours,
  isRecipeEnabled,
  orderCreatedSms,
  outForDeliverySms,
  paymentConfirmedSms,
  readyForPickupSms,
  riderBookedSms,
  reviewRequestSms,
  sellerNewOrderSms,
  smsPeso,
  smsShopName,
  unpaidReminderSms,
} from "./recipes";

const base = {
  shopName: "Tess Lifestyle PH",
  orderNumber: "TES-0001",
  total: "2077.00",
  paymentMethod: "gcash",
  deliveryType: "delivery",
  orderUrl: "https://kart.guma.one/tess/orders/TES-0001?t=abc",
};

const ascii = (s: string) => /^[\x20-\x7E]*$/.test(s);

test("peso is ASCII and drops zero centavos", () => {
  assert.equal(smsPeso("2077.00"), "P2,077");
  assert.equal(smsPeso(99.5), "P99.50");
  assert.equal(smsPeso("x"), "P0");
});

test("shop name is ASCII-folded and capped", () => {
  assert.equal(smsShopName("Niña's Café ✨"), "Nina's Cafe");
  assert.ok(smsShopName("A".repeat(50)).length <= 30);
  assert.equal(smsShopName("✨✨"), "Your shop");
});

test("every buyer text starts with the shop and stays ASCII", () => {
  const texts = [
    orderCreatedSms(base),
    orderCreatedSms({ ...base, paymentMethod: "cod" }),
    orderCreatedSms({ ...base, paymentMethod: "cod", deliveryType: "pickup" }),
    paymentConfirmedSms(base),
    readyForPickupSms({ ...base, deliveryType: "pickup", pickupAddress: "Blk 1 Lot 2, Quezon City", codDue: true }),
    outForDeliverySms({ ...base, codDue: true }),
    deliveredSms(base),
    abandonedCheckoutSms({ shopName: base.shopName, productTitle: "Wireless Headphones", url: "https://kart.guma.one/c/abc1234", step: 1 }),
    unpaidReminderSms(base),
  ];
  for (const t of texts) {
    assert.ok(t.startsWith("Tess Lifestyle PH: "), t);
    assert.ok(ascii(t), t);
  }
});

test("COD amount only when due", () => {
  assert.match(outForDeliverySms({ ...base, codDue: true }), /Pakihanda ang P2,077 cash/);
  assert.doesNotMatch(outForDeliverySms({ ...base, codDue: false }), /Pakihanda/);
});

test("e-wallet order text names the wallet and links the order page", () => {
  const t = orderCreatedSms(base);
  assert.match(t, /GCash/);
  assert.ok(t.includes(base.orderUrl));
});

test("abandoned steps differ", () => {
  const a = abandonedCheckoutSms({ shopName: "S", url: "u", step: 1 });
  const b = abandonedCheckoutSms({ shopName: "S", url: "u", step: 2 });
  assert.notEqual(a, b);
});

test("seller alert", () => {
  assert.match(sellerNewOrderSms({ orderNumber: "X-1", total: 100, paymentMethod: "cod", buyerName: "Ana" }), /Bagong order #X-1 - P100 \(COD\) mula kay Ana/);
});

test("quiet hours are 9 PM to 8 AM Manila", () => {
  assert.equal(isQuietHours(new Date("2026-10-04T13:30:00Z")), true); // 21:30 MNL
  assert.equal(isQuietHours(new Date("2026-10-04T23:59:00Z")), true); // 07:59 MNL
  assert.equal(isQuietHours(new Date("2026-10-04T00:00:00Z")), false); // 08:00 MNL
  assert.equal(isQuietHours(new Date("2026-10-04T12:59:00Z")), false); // 20:59 MNL
});

test("recipes default on", () => {
  assert.equal(isRecipeEnabled(undefined, "delivered"), true);
  assert.equal(isRecipeEnabled({ delivered: false }, "delivered"), false);
});

test("POS receipt text", async () => {
  const { posReceiptSms } = await import("./recipes");
  const t = posReceiptSms({
    shopName: "Tindahan ni Aling Nena",
    orderNumber: "TIN-0042",
    createdAt: "2026-10-04T03:15:00Z",
    items: [
      { title: "Sabon", quantity: 2, lineTotal: 90 },
      { title: "Kape 3-in-1", quantity: 1, lineTotal: 12 },
    ],
    totals: { total: 102, discountAmount: 0 },
    change: 98,
  });
  assert.match(t, /^Tindahan ni Aling Nena receipt #TIN-0042/);
  assert.match(t, /2x Sabon P90; 1x Kape 3-in-1 P12\. Total P102\. Sukli P98\. Salamat!$/);
  assert.ok(/^[\x20-\x7E]*$/.test(t));
});

test("Phase 14 campaign texts", async (t0) => {
  await t0.test("prefixes the shop, personalises, folds to ASCII and appends the link", async () => {
    const { campaignSms, smsSegments } = await import("./recipes");
    const t = campaignSms({ shopName: "Tess Lifestyle PH", body: "Hi {name}! ₱100 off 🎉 today", buyerName: "Ana Reyes", link: "https://kart.guma.one/tess?ref=sms" });
    assert.equal(t, "Tess Lifestyle PH: Hi Ana! P100 off today https://kart.guma.one/tess?ref=sms");
    assert.match(campaignSms({ shopName: "S", body: "Hello {NAME}" }), /Hello po$/);
    assert.equal(smsSegments("a".repeat(160)), 1);
    assert.equal(smsSegments("a".repeat(161)), 2);
  });
});

test("Phase 23: review request is ASCII, carries the order link, and is on unless the shop turns it off", () => {
  const body = reviewRequestSms(base);
  assert.ok(ascii(body), body);
  assert.ok(body.startsWith("Tess Lifestyle PH:"));
  assert.ok(body.includes(base.orderUrl));
  assert.equal(isRecipeEnabled({}, "review_request"), true, "on by default since Dec 2026");
  assert.equal(isRecipeEnabled({ review_request: false }, "review_request"), false);
  assert.equal(isRecipeEnabled({}, "delivered"), true, "others stay on by default");
});

test("Phase 22: back-in-stock text is ASCII with the shop name and link", () => {
  const body = backInStockSms({ shopName: "Tess Lifestyle PH", productTitle: "Piña Tote ✨", variantTitle: "Small", url: "https://kart.guma.one/tess/products/tote" });
  assert.ok(ascii(body), body);
  assert.ok(body.startsWith("Tess Lifestyle PH: May stock na ulit ang Pina Tote"));
  assert.ok(body.includes("(Small)"));
  assert.ok(body.endsWith("https://kart.guma.one/tess/products/tote"));
});

test("Phase 24: parcel waybill text carries the courier and tracking number", () => {
  const body = riderBookedSms({ ...base, courier: "J&T Express", trackingNumber: "JT 7788 9900" });
  assert.ok(ascii(body), body);
  assert.ok(body.includes("Naipadala na ang order #TES-0001 via J&T Express. Tracking no. JT77889900."));
  assert.ok(!riderBookedSms({ ...base, courier: "Lalamove" }).includes("Tracking no."));
});

test("Pro funnel: thank-you note is ASCII, opt-in, fits one SMS and the funnel set is right", async () => {
  const { thankYouSms, FUNNEL_RECIPES, smsSegments } = await import("./recipes");
  const body = thankYouSms({ ...base, buyerName: "Ána Reyes", shopUrl: "https://kart.guma.one/tess" });
  assert.ok(ascii(body), body);
  assert.ok(body.startsWith("Tess Lifestyle PH: Salamat, Ana!"));
  assert.ok(body.includes("#TES-0001"));
  assert.ok(body.endsWith("https://kart.guma.one/tess"));
  assert.ok(smsSegments(body) <= 1, `${body.length} chars`);
  assert.match(thankYouSms({ ...base, buyerName: null, shopUrl: "x" }), /: Salamat! /);
  assert.equal(isRecipeEnabled({}, "thank_you"), false);
  assert.equal(isRecipeEnabled({ thank_you: true }, "thank_you"), true);
  for (const r of ["abandoned_checkout", "unpaid_reminder", "thank_you"] as const) assert.ok(FUNNEL_RECIPES.has(r), r);
  for (const r of ["order_created", "payment_confirmed", "shipped", "out_for_delivery", "delivered", "review_request"] as const) assert.ok(!FUNNEL_RECIPES.has(r), r);
});

test("Review ask email: one button to the review card, Taglish, no made-up claims", async () => {
  const { reviewRequestEmail } = await import("./email-templates");
  const mail = reviewRequestEmail({ shopName: "Tess Lifestyle PH", orderNumber: "TES-0001", buyerName: "Ana Reyes", firstItem: "Pina Tote", reviewUrl: "https://kart.guma.one/tess/orders/TES-0001?t=abc#review" });
  assert.match(mail.subject, /Pina Tote/);
  assert.ok(mail.text.includes("https://kart.guma.one/tess/orders/TES-0001?t=abc#review"));
  assert.ok(mail.html.includes("I-rate ang order"));
  assert.ok(mail.html.includes("Hi Ana!"));
  assert.ok(!mail.html.includes("<script"));
  const noName = reviewRequestEmail({ shopName: "<b>Shop</b>", orderNumber: "X-1", reviewUrl: "https://x.test/o?t=1#review" });
  assert.ok(noName.html.includes("&lt;b&gt;Shop&lt;/b&gt;"), "shop name is escaped");
  assert.match(noName.subject, /ang order mo/);
});
