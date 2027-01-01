/**
 * GumaFlex reading the seller's own shop (local Postgres only). See docs/GUMAFLEX-SYNC.md.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { inArray } from "drizzle-orm";
import { closeDb, getDb } from "./client";
import { getFlexProductImage, getFlexShop } from "./queries/flex";
import { productImages, productVariants, products, tenants, users } from "./schema/index";

describe("GumaFlex shop link", () => {
  const tag = Date.now().toString(36);
  let shopA = "", shopB = "", paused = "";
  let owner = "", staff = "", buyer = "", other = "", pausedOwner = "";
  let dress = "", bag = "", draft = "", theirs = "";

  before(async () => {
    const db = getDb();
    const t = await db.insert(tenants).values([
      { slug: `flex-a-${tag}`, name: "Kusina ni Liza" },
      { slug: `flex-b-${tag}`, name: "Other Shop" },
      { slug: `flex-c-${tag}`, name: "Paused Shop", status: "suspended" },
    ]).returning({ id: tenants.id });
    [shopA, shopB, paused] = t.map((r) => r.id);
    const u = await db.insert(users).values([
      { role: "seller_owner", tenantId: shopA },
      { role: "seller_staff", tenantId: shopA },
      { role: "customer" },
      { role: "seller_owner", tenantId: shopB },
      { role: "seller_owner", tenantId: paused },
    ]).returning({ id: users.id });
    [owner, staff, buyer, other, pausedOwner] = u.map((r) => r.id);
    const p = await db.insert(products).values([
      { tenantId: shopA, title: "Floral dress", slug: "floral-dress", basePrice: "199.00", status: "active", createdAt: new Date(2000) },
      { tenantId: shopA, title: "Tote bag", slug: "tote-bag", basePrice: "350.50", status: "active", createdAt: new Date(1000), optionsJson: [{ name: "Colour", values: ["Red", "Blue"] }] },
      { tenantId: shopA, title: "Not ready", slug: "not-ready", basePrice: "10.00", status: "draft" },
      { tenantId: shopB, title: "Theirs", slug: "theirs", basePrice: "5.00", status: "active" },
    ]).returning({ id: products.id });
    [dress, bag, draft, theirs] = p.map((r) => r.id);
    await db.insert(productVariants).values([
      { productId: dress, title: "Default", price: "199.00", imageUrl: `/uploads/products/${shopA}/dress.jpg` },
      { productId: bag, title: "Red", price: "350.50", position: 0 },
      { productId: theirs, title: "Default", price: "5.00", imageUrl: `/uploads/products/${shopB}/theirs.jpg` },
    ]);
    await db.insert(productImages).values([{ productId: bag, url: `/uploads/products/${shopA}/bag.jpg` }]);
  });

  after(async () => {
    const db = getDb();
    await db.delete(products).where(inArray(products.tenantId, [shopA, shopB, paused]));
    await db.delete(users).where(inArray(users.id, [owner, staff, buyer, other, pausedOwner]));
    await db.delete(tenants).where(inArray(tenants.id, [shopA, shopB, paused]));
    await closeDb();
  });

  it("gives the owner their products on sale, newest first, with a photo each", async () => {
    const shop = await getFlexShop(owner);
    assert.equal(shop?.name, "Kusina ni Liza");
    assert.equal(shop?.slug, `flex-a-${tag}`);
    assert.deepEqual(shop?.products, [
      { id: dress, slug: "floral-dress", title: "Floral dress", price: "199.00", hasOptions: false, imageUrl: `/uploads/products/${shopA}/dress.jpg` },
      { id: bag, slug: "tote-bag", title: "Tote bag", price: "350.50", hasOptions: true, imageUrl: `/uploads/products/${shopA}/bag.jpg` },
    ]);
  });

  it("gives staff the same shop", async () => {
    assert.equal((await getFlexShop(staff))?.products.length, 2);
  });

  it("gives nothing to a buyer, or to the owner of a shop that is not active", async () => {
    assert.equal(await getFlexShop(buyer), null);
    assert.equal(await getFlexShop(pausedOwner), null);
  });

  it("finds a photo only for a product on sale in the caller's own shop", async () => {
    assert.deepEqual(await getFlexProductImage(owner, dress), { tenantId: shopA, imageUrl: `/uploads/products/${shopA}/dress.jpg` });
    assert.equal(await getFlexProductImage(owner, theirs), null);
    assert.equal(await getFlexProductImage(other, dress), null);
    assert.equal(await getFlexProductImage(owner, draft), null);
    assert.equal(await getFlexProductImage(buyer, dress), null);
  });
});
