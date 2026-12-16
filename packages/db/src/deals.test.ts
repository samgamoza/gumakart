/** GumaChat pipeline (migration 0055): chats tied to customers by phone, and deals moved through the six stages. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { closeDb, getDb } from "./client";
import { getActiveDealForThread, getOrCreateActiveDeal, linkThreadToCustomerByPhone, listCustomerChatIdentities, listDealsForBoard, moveDeal, noteDealProgress, syncDealsFromOrders } from "./queries/deals";
import { createOrderForTenant } from "./queries/orders";
import { createPrefilledChatCheckoutLink } from "./queries/social-automation";
import { recordSocialMessage, upsertSocialAccount } from "./queries/social-inbox";
import {
  checkoutLinkItems,
  checkoutLinks,
  customers,
  deals,
  orderItems,
  orderStatusHistory,
  orders,
  productVariants,
  products,
  socialAccounts,
  socialMessages,
  socialThreads,
  stockMovements,
  tenants,
} from "./schema/index";

const url = process.env.DATABASE_URL ?? "";
if (/neon\.tech|neon\.database|amazonaws|supabase|render\.com/i.test(url)) throw new Error("Refusing to run destructive tests against a hosted database.");
if (!url) throw new Error("DATABASE_URL is not set (use the local Postgres).");

const db = getDb();
const run = randomUUID().slice(0, 8);
const shop = { id: "", slug: `test-deals-${run}` };
const other = { id: "", slug: `test-deals-o-${run}` };
const accounts = { messenger: "", instagram: "", otherShop: "" };
const flan = { id: "", variantId: "" };
// A phone unique to this run, so reruns never collide on the shop's customer list.
const tail = String(parseInt(run, 16) % 10_000_000).padStart(7, "0");
const phone = `0917${tail}`;

before(async () => {
  for (const t of [shop, other]) {
    const [row] = await db.insert(tenants).values({ slug: t.slug, name: `Shop ${t.slug}`, status: "active", subscriptionPlan: "pro_live" }).returning();
    t.id = row!.id;
  }
  const fb = await upsertSocialAccount({ tenantId: shop.id, platform: "messenger", externalId: `page-${run}`, name: "Page", pageId: `page-${run}`, accessTokenSealed: null });
  const ig = await upsertSocialAccount({ tenantId: shop.id, platform: "instagram", externalId: `ig-${run}`, name: "IG", pageId: `page-${run}`, accessTokenSealed: null });
  const o = await upsertSocialAccount({ tenantId: other.id, platform: "messenger", externalId: `page-o-${run}`, name: "Other Page", pageId: `page-o-${run}`, accessTokenSealed: null });
  Object.assign(accounts, { messenger: fb.id, instagram: ig.id, otherShop: o.id });
  // Made to order, so stock never blocks a link or an order in these tests.
  const [p] = await db.insert(products).values({ tenantId: shop.id, title: "Leche Flan", slug: `flan-${run}`, status: "active", basePrice: "180.00", trackInventory: false }).returning();
  const [v] = await db.insert(productVariants).values({ productId: p!.id, title: "Default", price: "180.00", stockQty: 0, sku: `FLAN-${run}` }).returning();
  Object.assign(flan, { id: p!.id, variantId: v!.id });
});

after(async () => {
  const tid = [shop.id, other.id];
  await db.delete(deals).where(inArray(deals.tenantId, tid)).catch(() => undefined);
  // Orders and stock movements are append-only (security G3): what cannot be deleted stays, under this run's test shop.
  const shopOrders = db.select({ id: orders.id }).from(orders).where(inArray(orders.tenantId, tid));
  await db.delete(orderStatusHistory).where(inArray(orderStatusHistory.orderId, shopOrders)).catch(() => undefined);
  await db.delete(orderItems).where(inArray(orderItems.orderId, shopOrders)).catch(() => undefined);
  await db.delete(orders).where(inArray(orders.tenantId, tid)).catch(() => undefined);
  await db.delete(stockMovements).where(inArray(stockMovements.tenantId, tid)).catch(() => undefined);
  await db.update(socialThreads).set({ activeCheckoutLinkId: null }).where(inArray(socialThreads.tenantId, tid)).catch(() => undefined);
  const links = db.select({ id: checkoutLinks.id }).from(checkoutLinks).where(inArray(checkoutLinks.tenantId, tid));
  await db.delete(checkoutLinkItems).where(inArray(checkoutLinkItems.linkId, links)).catch(() => undefined);
  await db.delete(checkoutLinks).where(inArray(checkoutLinks.tenantId, tid)).catch(() => undefined);
  await db.delete(socialMessages).where(inArray(socialMessages.tenantId, tid)).catch(() => undefined);
  await db.delete(socialThreads).where(inArray(socialThreads.tenantId, tid)).catch(() => undefined);
  await db.delete(socialAccounts).where(inArray(socialAccounts.tenantId, tid)).catch(() => undefined);
  await db.delete(customers).where(inArray(customers.tenantId, tid)).catch(() => undefined);
  const prods = db.select({ id: products.id }).from(products).where(inArray(products.tenantId, tid));
  await db.delete(productVariants).where(inArray(productVariants.productId, prods)).catch(() => undefined);
  await db.delete(products).where(inArray(products.tenantId, tid)).catch(() => undefined);
  await db.delete(tenants).where(inArray(tenants.id, tid)).catch(() => undefined);
  await closeDb();
});

async function chat(tenantId: string, accountId: string, platform: "messenger" | "instagram", user: string) {
  const r = await recordSocialMessage({ account: { id: accountId, tenantId, platform }, userId: user, messageId: `m-${randomUUID()}`, text: "HM po?", kind: "text", at: new Date() });
  return r.threadId;
}

describe("cross-channel identity", () => {
  it("ties a Messenger chat and an Instagram chat to one customer by phone, however it is typed", async () => {
    const fbThread = await chat(shop.id, accounts.messenger, "messenger", `psid-${run}`);
    const igThread = await chat(shop.id, accounts.instagram, "instagram", `igsid-${run}`);

    const first = await linkThreadToCustomerByPhone(shop.id, fbThread, { phone, name: "Ana Reyes" });
    assert.equal(first.status, "linked");
    assert.ok(first.status === "linked" && first.createdCustomer, "the shop had no such customer, so one is made");

    const second = await linkThreadToCustomerByPhone(shop.id, igThread, { phone: `+63 ${phone.slice(1, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}` });
    assert.equal(second.status, "linked");
    assert.ok(second.status === "linked" && !second.createdCustomer, "the same number in another spelling finds the same customer");
    assert.equal(first.status === "linked" && second.status === "linked" && first.customerId === second.customerId, true);

    const customerId = first.status === "linked" ? first.customerId : "";
    const rows = await db.select().from(customers).where(eq(customers.tenantId, shop.id));
    assert.equal(rows.length, 1, "one buyer on two channels is one customer record");
    assert.equal(rows[0]!.phone, phone);
    assert.equal(rows[0]!.name, "Ana Reyes");

    const identities = await listCustomerChatIdentities(shop.id, customerId);
    assert.deepEqual(identities.map((i) => i.platform).sort(), ["instagram", "messenger"]);

    assert.equal((await linkThreadToCustomerByPhone(shop.id, fbThread, { phone })).status, "already_linked");
  });

  it("never moves a chat to another customer, never overwrites a known name, and rejects bad input", async () => {
    const thread = await chat(shop.id, accounts.messenger, "messenger", `psid-b-${run}`);
    const mine = await linkThreadToCustomerByPhone(shop.id, thread, { phone, name: "Someone Else" });
    assert.equal(mine.status, "linked");
    const [cust] = await db.select().from(customers).where(eq(customers.tenantId, shop.id));
    assert.equal(cust!.name, "Ana Reyes", "a later chat does not rename a customer the shop already knows");

    const otherPhone = `0918${tail}`;
    const conflict = await linkThreadToCustomerByPhone(shop.id, thread, { phone: otherPhone });
    assert.equal(conflict.status, "conflict");
    const [still] = await db.select({ customerId: socialThreads.customerId }).from(socialThreads).where(eq(socialThreads.id, thread));
    assert.equal(still!.customerId, cust!.id, "the chat stays with its first customer");

    assert.equal((await linkThreadToCustomerByPhone(shop.id, thread, { phone: "call me" })).status, "invalid_phone");
    assert.equal((await linkThreadToCustomerByPhone(shop.id, randomUUID(), { phone })).status, "not_found");
  });

  it("keeps shops apart: another shop cannot link or read this shop's chat", async () => {
    const thread = await chat(shop.id, accounts.messenger, "messenger", `psid-c-${run}`);
    assert.equal((await linkThreadToCustomerByPhone(other.id, thread, { phone })).status, "not_found");
    const otherCustomers = await db.select().from(customers).where(eq(customers.tenantId, other.id));
    assert.equal(otherCustomers.length, 0, "a refused link makes no customer in the other shop");
    const [mine] = await db.select().from(customers).where(eq(customers.tenantId, shop.id));
    assert.deepEqual(await listCustomerChatIdentities(other.id, mine!.id), []);
  });
});

describe("deal pipeline", () => {
  it("makes one deal per chat, picks up the customer when the phone arrives, and walks the loop", async () => {
    const thread = await chat(shop.id, accounts.messenger, "messenger", `psid-d-${run}`);
    const deal = await getOrCreateActiveDeal(shop.id, thread);
    assert.ok(deal);
    assert.equal(deal.stage, "NEW_LEAD");
    assert.equal(deal.customerId, null);
    assert.equal((await getOrCreateActiveDeal(shop.id, thread))!.id, deal.id, "asking again returns the same deal");

    const [a, b] = await Promise.all([getOrCreateActiveDeal(shop.id, thread), getOrCreateActiveDeal(shop.id, thread)]);
    assert.equal(a!.id, b!.id);

    const linked = await linkThreadToCustomerByPhone(shop.id, thread, { phone: `0919${tail}`, name: "Ben Cruz" });
    assert.equal(linked.status, "linked");
    assert.equal((await getActiveDealForThread(shop.id, thread))!.customerId, linked.status === "linked" ? linked.customerId : "x");

    const items = [{ productId: randomUUID(), variantId: null, title: "Ube Pandesal", quantity: 2, unitPrice: "240.00" }];
    const quoted = await moveDeal(shop.id, deal.id, "QUOTED", { items, totalAmount: "530.00" });
    assert.ok(quoted.ok && quoted.changed);
    assert.equal(quoted.ok && quoted.deal.totalAmount, "530.00");
    const status = async () => (await db.select({ s: socialThreads.conversionStatus }).from(socialThreads).where(eq(socialThreads.id, thread)))[0]!.s;
    assert.equal(await status(), "cart");

    const back = await moveDeal(shop.id, deal.id, "INTERESTED");
    assert.deepEqual(back, { ok: false, reason: "illegal_move", from: "QUOTED", to: "INTERESTED" });
    const unpaid = await moveDeal(shop.id, deal.id, "FULFILLED");
    assert.equal(unpaid.ok, false, "nothing is delivered unpaid");

    const follow = new Date(Date.now() + 86_400_000);
    assert.ok((await moveDeal(shop.id, deal.id, "PAYMENT_PENDING", { followupScheduledAt: follow })).ok);
    assert.equal(await status(), "checkout_started");

    const won = await moveDeal(shop.id, deal.id, "CLOSED_WON", { followupScheduledAt: null });
    assert.ok(won.ok && won.deal.closedAt, "paid sets closed_at");
    assert.equal(await status(), "converted");
    assert.equal(await getActiveDealForThread(shop.id, thread), null, "a paid deal is no longer the one being worked");

    const done = await moveDeal(shop.id, deal.id, "FULFILLED");
    assert.ok(done.ok && done.deal.fulfilledAt, "delivered sets fulfilled_at");
    assert.equal((await moveDeal(shop.id, deal.id, "CLOSED_LOST")).ok, false, "a delivered deal is final");

    const repeat = await getOrCreateActiveDeal(shop.id, thread);
    assert.notEqual(repeat!.id, deal.id, "a repeat order is a new deal on the same chat");
    assert.equal(repeat!.stage, "NEW_LEAD");
    assert.equal(repeat!.customerId, linked.status === "linked" ? linked.customerId : "x");
  });

  it("loses and reopens a deal, keeps an escalated chat escalated, and refuses a second live deal", async () => {
    const thread = await chat(shop.id, accounts.messenger, "messenger", `psid-e-${run}`);
    const deal = (await getOrCreateActiveDeal(shop.id, thread))!;
    await moveDeal(shop.id, deal.id, "PAYMENT_PENDING", { followupScheduledAt: new Date(Date.now() + 3_600_000) });

    const lost = await moveDeal(shop.id, deal.id, "CLOSED_LOST", { lostReason: "Too far to deliver" });
    assert.ok(lost.ok);
    assert.equal(lost.ok && lost.deal.followupScheduledAt, null, "nothing left to chase on a lost deal");
    assert.equal(lost.ok && lost.deal.lostReason, "Too far to deliver");

    const fresh = (await getOrCreateActiveDeal(shop.id, thread))!;
    assert.notEqual(fresh.id, deal.id, "a lost chat that comes back starts a fresh lead");
    assert.deepEqual(await moveDeal(shop.id, deal.id, "NEW_LEAD"), { ok: false, reason: "active_deal_exists" });

    await moveDeal(shop.id, fresh.id, "CLOSED_LOST");
    const reopened = await moveDeal(shop.id, deal.id, "NEW_LEAD");
    assert.ok(reopened.ok);
    assert.equal(reopened.ok && reopened.deal.closedAt, null);
    assert.equal(reopened.ok && reopened.deal.lostReason, null);

    await db.update(socialThreads).set({ conversionStatus: "escalated" }).where(eq(socialThreads.id, thread));
    await moveDeal(shop.id, deal.id, "QUOTED");
    const [t] = await db.select({ s: socialThreads.conversionStatus }).from(socialThreads).where(eq(socialThreads.id, thread));
    assert.equal(t!.s, "escalated", "who is answering is not changed by a stage move");

    const same = await moveDeal(shop.id, deal.id, "QUOTED");
    assert.ok(same.ok && !same.changed, "moving to the stage it is in changes nothing");
  });

  it("starts a chat that already had a checkout link at 'waiting for payment'", async () => {
    const thread = await chat(shop.id, accounts.messenger, "messenger", `psid-f-${run}`);
    await db.update(socialThreads).set({ conversionStatus: "checkout_started" }).where(eq(socialThreads.id, thread));
    assert.equal((await getOrCreateActiveDeal(shop.id, thread))!.stage, "PAYMENT_PENDING");
  });

  it("keeps shops apart and lists the board newest first", async () => {
    const thread = await chat(shop.id, accounts.messenger, "messenger", `psid-g-${run}`);
    const deal = (await getOrCreateActiveDeal(shop.id, thread))!;
    assert.equal(await getOrCreateActiveDeal(other.id, thread), null);
    assert.deepEqual(await moveDeal(other.id, deal.id, "QUOTED"), { ok: false, reason: "not_found" });
    assert.deepEqual(await listDealsForBoard(other.id), []);

    await moveDeal(shop.id, deal.id, "INTERESTED", { items: [{ productId: randomUUID(), variantId: null, title: "Flan", quantity: 3, unitPrice: "180.00" }] });
    const board = await listDealsForBoard(shop.id);
    assert.equal(board[0]!.id, deal.id, "the deal just touched is first");
    assert.equal(board[0]!.itemCount, 3);
    assert.equal(board[0]!.platform, "messenger");
    const interested = await listDealsForBoard(shop.id, { stages: ["INTERESTED"] });
    assert.ok(interested.length >= 1 && interested.every((d) => d.stage === "INTERESTED"));
  });
});

describe("order orchestrator: deals follow the shop's links and orders", () => {
  const dealById = async (id: string) => (await db.select().from(deals).where(eq(deals.id, id)))[0]!;
  const threadRow = async (id: string) => (await db.select().from(socialThreads).where(eq(socialThreads.id, id)))[0]!;

  async function chatWithLink(user: string) {
    const threadId = await chat(shop.id, accounts.messenger, "messenger", user);
    const link = await createPrefilledChatCheckoutLink(shop.id, { threadId, items: [{ productId: flan.id, quantity: 2 }], paymentMethod: "cod", prefill: {} });
    assert.ok(link.ok, "the chat link is made");
    return { threadId, linkId: link.ok ? link.linkId : "" };
  }
  const order = (linkId: string, buyerPhone: string) =>
    createOrderForTenant({ tenantSlug: shop.slug, items: [{ productId: flan.id, quantity: 2 }], customer: { name: "Carla Santos", phone: buyerPhone }, deliveryType: "pickup", paymentMethod: "cod", deliveryFee: 0, minOrderAmount: 0, checkoutLinkId: linkId });

  it("link sent → waiting for payment with the quote; order placed → won and tied to the customer; delivered → delivered", async () => {
    const { threadId, linkId } = await chatWithLink(`psid-o1-${run}`);
    await syncDealsFromOrders();
    const pending = (await getActiveDealForThread(shop.id, threadId))!;
    assert.equal(pending.stage, "PAYMENT_PENDING");
    assert.equal(pending.checkoutLinkId, linkId);
    assert.equal(pending.items.length, 1);
    assert.equal(pending.items[0]!.title, "Leche Flan", "a 'Default' option is not shown in the title");
    assert.equal(pending.items[0]!.quantity, 2);
    assert.equal(pending.items[0]!.unitPrice, "180.00");
    assert.equal(pending.totalAmount, "360.00");

    await syncDealsFromOrders();
    assert.equal((await dealById(pending.id)).updatedAt.getTime(), pending.updatedAt.getTime(), "running again changes nothing");

    const placed = await order(linkId, `0920${tail}`);
    await db.update(orders).set({ paymentState: "cod_due" }).where(eq(orders.id, placed.id));
    await syncDealsFromOrders();
    const won = await dealById(pending.id);
    const [o] = await db.select().from(orders).where(eq(orders.id, placed.id));
    assert.equal(won.stage, "CLOSED_WON");
    assert.equal(won.orderId, placed.id);
    assert.equal(won.totalAmount, Number(o!.total).toFixed(2), "the deal takes the order's total");
    assert.ok(o!.customerRecordId, "the order made a customer record");
    assert.equal((await threadRow(threadId)).customerId, o!.customerRecordId, "the chat is tied to the buyer's customer record");
    assert.equal(won.customerId, o!.customerRecordId);
    assert.equal((await threadRow(threadId)).conversionStatus, "converted");

    await db.update(orders).set({ fulfillmentState: "delivered" }).where(eq(orders.id, placed.id));
    await syncDealsFromOrders();
    const done = await dealById(pending.id);
    assert.equal(done.stage, "FULFILLED");
    assert.ok(done.fulfilledAt);

    await syncDealsFromOrders();
    assert.equal((await db.select().from(deals).where(eq(deals.orderId, placed.id))).length, 1, "one order is one deal, however often the job runs");
  });

  it("an unpaid order does not win the deal; paying does; cancelling loses it with the reason", async () => {
    const { threadId, linkId } = await chatWithLink(`psid-o2-${run}`);
    const placed = await order(linkId, `0921${tail}`);
    await db.update(orders).set({ paymentState: "unpaid" }).where(eq(orders.id, placed.id));
    await syncDealsFromOrders();
    const waiting = (await getActiveDealForThread(shop.id, threadId))!;
    assert.equal(waiting.stage, "PAYMENT_PENDING");
    assert.equal(waiting.orderId, null, "an unpaid order is not a won deal");

    await db.update(orders).set({ paymentState: "paid" }).where(eq(orders.id, placed.id));
    await syncDealsFromOrders();
    assert.equal((await dealById(waiting.id)).stage, "CLOSED_WON");

    await db.update(orders).set({ orderState: "cancelled", cancelledAt: new Date(), cancelReason: "Buyer changed mind" }).where(eq(orders.id, placed.id));
    await syncDealsFromOrders();
    const lost = await dealById(waiting.id);
    assert.equal(lost.stage, "CLOSED_LOST");
    assert.equal(lost.lostReason, "Order cancelled: Buyer changed mind");
    assert.equal((await threadRow(threadId)).conversionStatus, "lost");

    await syncDealsFromOrders();
    assert.equal((await db.select().from(deals).where(eq(deals.socialThreadId, threadId))).length, 1, "a cancelled order does not start a new deal");
  });
});

describe("qualify and quote as the chat gets there", () => {
  it("moves a deal forward only, and never pulls back one that is waiting for payment", async () => {
    const thread = await chat(shop.id, accounts.messenger, "messenger", `psid-q-${run}`);
    assert.equal(await noteDealProgress(shop.id, thread, "INTERESTED"), "INTERESTED", "the chat's deal is made and qualified");
    assert.equal(await noteDealProgress(shop.id, thread, "INTERESTED"), "INTERESTED", "asking again changes nothing");
    assert.equal(await noteDealProgress(shop.id, thread, "QUOTED"), "QUOTED");
    assert.equal(await noteDealProgress(shop.id, thread, "INTERESTED"), "QUOTED", "a later product question does not undo the quote");

    const deal = (await getActiveDealForThread(shop.id, thread))!;
    await moveDeal(shop.id, deal.id, "PAYMENT_PENDING");
    assert.equal(await noteDealProgress(shop.id, thread, "QUOTED"), "PAYMENT_PENDING");
    assert.equal(await noteDealProgress(other.id, thread, "INTERESTED"), null, "another shop cannot touch this chat");
    assert.equal((await db.select().from(deals).where(eq(deals.socialThreadId, thread))).length, 1);
  });
});
