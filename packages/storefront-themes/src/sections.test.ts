import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeSectionSettings,
  orderShopSections,
  RENDERER_SECTIONS,
  sectionsForRenderer,
} from "./sections";

const organic = RENDERER_SECTIONS.organic;
const ids = (list: { id: string }[]) => list.map((s) => s.id);

test("no saved order keeps the template's order, all visible", () => {
  const out = orderShopSections(organic, null);
  assert.deepEqual(ids(out), ["hero", "categories", "products"]);
  assert.ok(out.every((s) => !s.hidden));
});

test("follows the seller's order and hides what they hid", () => {
  const out = orderShopSections(organic, [
    { id: "products" },
    { id: "hero", hidden: true },
    { id: "categories" },
  ]);
  assert.deepEqual(ids(out), ["products", "hero", "categories"]);
  assert.equal(out.find((s) => s.id === "hero")?.hidden, true);
});

test("blocks the seller never placed keep their default spot; unknown ids are ignored", () => {
  const out = orderShopSections(organic, [{ id: "products" }, { id: "hero" }, { id: "gallery" }]);
  // categories follows hero, as in the template
  assert.deepEqual(ids(out), ["products", "hero", "categories"]);
});

test("a shop always shows at least one products block", () => {
  const out = orderShopSections(RENDERER_SECTIONS.kaira, [
    { id: "newArrivals", hidden: true },
    { id: "bestSellers", hidden: true },
  ]);
  assert.equal(out.find((s) => s.id === "newArrivals")?.hidden, false);
  assert.equal(out.find((s) => s.id === "bestSellers")?.hidden, true);
});

test("saved settings are cleaned", () => {
  assert.deepEqual(
    normalizeSectionSettings([{ id: "hero", hidden: true }, { id: "hero" }, { id: "<x>" }, 5, { id: "about", hidden: "yes" }]),
    [{ id: "hero", hidden: true }, { id: "about" }]
  );
  assert.deepEqual(normalizeSectionSettings("nope"), []);
});

test("every template has unique ids and at least one products block", () => {
  for (const [renderer, defs] of Object.entries(RENDERER_SECTIONS)) {
    const list: readonly { id: string; products?: boolean }[] = defs;
    assert.equal(new Set(list.map((d) => d.id)).size, list.length, `${renderer} repeats an id`);
    assert.ok(list.some((d) => d.products), `${renderer} has no products block`);
  }
  assert.equal(sectionsForRenderer("palenke"), null);
});
