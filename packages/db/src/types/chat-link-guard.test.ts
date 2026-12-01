/** Phase 2 chat-to-checkout: the AI's checkout link only for a named, in-stock option in a quantity that's there. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkChatLinkItems, type GuardProduct } from "./chat-link-guard";

const shirt: GuardProduct = {
  productId: "p-shirt",
  title: "Classic Tee",
  variants: [
    { variantId: "v-red-m", title: "Red / M", price: 350, inStock: true, stockLeft: 4 },
    { variantId: "v-red-l", title: "Red / L", price: 350, inStock: false, stockLeft: 0 },
    { variantId: "v-blk-m", title: "Black / M", price: 350, inStock: true, stockLeft: 2 },
  ],
};
const pandesal: GuardProduct = { productId: "p-pan", title: "Ube Pandesal", variants: [{ variantId: "v-pan", title: "Default", price: 120, inStock: true, stockLeft: null }] };
const soldOut: GuardProduct = {
  productId: "p-cake",
  title: "Mango Cake",
  variants: [
    { variantId: "v-6", title: '6"', price: 600, inStock: false, stockLeft: 0 },
    { variantId: "v-8", title: '8"', price: 900, inStock: false, stockLeft: 0 },
  ],
};
const inventory = [shirt, pandesal, soldOut];

describe("chat link guard", () => {
  it("available option: the link gets exactly that option", () => {
    const r = checkChatLinkItems([{ productId: "p-shirt", variantId: "v-red-m", quantity: 2 }], inventory);
    assert.deepEqual(r, { ok: true, items: [{ productId: "p-shirt", variantId: "v-red-m", quantity: 2 }] });
  });

  it("one-option product needs no choice; untracked stock has no quantity limit", () => {
    const r = checkChatLinkItems([{ productId: "p-pan", quantity: 30 }], inventory);
    assert.deepEqual(r, { ok: true, items: [{ productId: "p-pan", variantId: "v-pan", quantity: 30 }] });
  });

  it("ambiguous: several options and none chosen → ask, offering only in-stock options", () => {
    const r = checkChatLinkItems([{ productId: "p-shirt", quantity: 1 }], inventory);
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.reason, "variant_required");
    assert.deepEqual(r.options?.map((o) => o.variant_id), ["v-red-m", "v-blk-m"]);
    assert.equal(r.productTitle, "Classic Tee");
  });

  it("out of stock: refused, with the in-stock alternatives", () => {
    const r = checkChatLinkItems([{ productId: "p-shirt", variantId: "v-red-l", quantity: 1 }], inventory);
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.reason, "out_of_stock");
    assert.deepEqual(r.options?.map((o) => o.title), ["Red / M", "Black / M"]);
  });

  it("sold out in every option: no alternatives, the message points to another product or the seller", () => {
    for (const items of [[{ productId: "p-cake", variantId: "v-8", quantity: 1 }], [{ productId: "p-cake", quantity: 1 }]]) {
      const r = checkChatLinkItems(items, inventory);
      assert.equal(r.ok, false);
      if (r.ok) continue;
      assert.deepEqual(r.options, []);
      assert.match(r.message, /out of stock in every option/);
    }
  });

  it("more than is left: refused with the real count; repeated lines of one option add up", () => {
    const r = checkChatLinkItems([{ productId: "p-shirt", variantId: "v-blk-m", quantity: 3 }], inventory);
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.reason, "not_enough_stock");
      assert.equal(r.stockLeft, 2);
    }
    const twice = checkChatLinkItems(
      [
        { productId: "p-shirt", variantId: "v-blk-m", quantity: 1 },
        { productId: "p-shirt", variantId: "v-blk-m", quantity: 2 },
      ],
      inventory
    );
    assert.equal(twice.ok, false);
  });

  it("an option from another product, an unknown product, or no items → refused", () => {
    const wrong = checkChatLinkItems([{ productId: "p-shirt", variantId: "v-pan", quantity: 1 }], inventory);
    assert.equal(!wrong.ok && wrong.reason, "variant_not_found");
    const unknown = checkChatLinkItems([{ productId: "p-gone", quantity: 1 }], inventory);
    assert.equal(!unknown.ok && unknown.reason, "invalid_items");
    const none = checkChatLinkItems([], inventory);
    assert.equal(!none.ok && none.reason, "invalid_items");
  });

  it("quantity is clamped to 1–99 before the stock check", () => {
    const r = checkChatLinkItems([{ productId: "p-pan", quantity: 0 }], inventory);
    assert.deepEqual(r.ok && r.items[0]!.quantity, 1);
  });
});
