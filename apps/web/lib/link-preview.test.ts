/** Link cards for shops and products: real photos only, absolute URLs, seller SEO fields win. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clip, isStockImage, previewImageUrl, previewPeso, productPreviewMetadata, shopPreviewMetadata, type PreviewShop } from "./link-preview";

const BASE = "https://kart.guma.one";
const shop: PreviewShop = {
  slug: "aling-nena",
  name: "Aling Nena's Kakanin",
  tagline: "Bibingka, puto at kutsinta tuwing umaga",
  logoUrl: "/uploads/products/t1/logo.png",
  coverUrl: null,
  products: [{ image: null }, { image: "/uploads/products/t1/puto.jpg" }],
};
const og = (m: ReturnType<typeof shopPreviewMetadata>) => m.openGraph as { title: string; description: string; url: string; images?: Array<{ url: string }> };

describe("link previews", () => {
  it("image URLs are absolute; uploads come at 1200 px; unusable ones are dropped", () => {
    assert.equal(previewImageUrl("/uploads/products/t1/puto.jpg", BASE), `${BASE}/uploads/products/t1/puto.jpg?w=1200`);
    assert.equal(previewImageUrl("/brand/cover.png", BASE), `${BASE}/brand/cover.png`);
    assert.equal(previewImageUrl("https://images.unsplash.com/x.jpg", BASE), "https://images.unsplash.com/x.jpg");
    for (const bad of ["", null, "data:image/png;base64,xx", "blob:abc", "/logo.svg", "relative/path.jpg"]) assert.equal(previewImageUrl(bad, BASE), null, String(bad));
  });

  it("a shop card: its name, its tagline, and its own photo (cover, else logo, else a product)", () => {
    const m = shopPreviewMetadata(shop, BASE);
    assert.equal(og(m).title, "Aling Nena's Kakanin", "tagline isn't repeated in the title");
    assert.equal(og(m).description, shop.tagline);
    assert.equal(og(m).url, `${BASE}/aling-nena`);
    assert.equal(og(m).images?.[0]?.url, `${BASE}/uploads/products/t1/logo.png?w=1200`);
    assert.equal(og(shopPreviewMetadata({ ...shop, coverUrl: "/uploads/products/t1/cover.jpg" }, BASE)).images?.[0]?.url, `${BASE}/uploads/products/t1/cover.jpg?w=1200`);
    assert.equal(og(shopPreviewMetadata({ ...shop, logoUrl: null }, BASE)).images?.[0]?.url, `${BASE}/uploads/products/t1/puto.jpg?w=1200`);
    const bare = shopPreviewMetadata({ slug: "x", name: "X Shop" }, BASE);
    assert.equal(og(bare).images, undefined, "no photo → no image tag, never a stock one");
    assert.equal(bare.twitter && (bare.twitter as { card: string }).card, "summary");
    assert.match(og(bare).description, /no app needed/);
  });

  it("design-default stock photos never appear in a card", () => {
    assert.ok(isStockImage("https://images.unsplash.com/photo-1556742049?w=600&q=80"));
    assert.ok(!isStockImage("/uploads/products/t1/puto.jpg"));
    const stockCover = { ...shop, coverUrl: "https://images.unsplash.com/photo-1?w=1600", logoUrl: null, products: [{ image: "https://images.unsplash.com/photo-2" }] };
    assert.equal(og(shopPreviewMetadata(stockCover, BASE)).images, undefined, "only stock photos → no image");
    assert.equal(og(productPreviewMetadata(stockCover, { slug: "p", title: "P", price: 1, image: "https://images.unsplash.com/photo-3" }, BASE)).images, undefined);
    const withOwn = { ...stockCover, products: [{ image: "https://images.unsplash.com/photo-2" }, { image: "/uploads/products/t1/puto.jpg" }] };
    assert.equal(og(shopPreviewMetadata(withOwn, BASE)).images?.[0]?.url, `${BASE}/uploads/products/t1/puto.jpg?w=1200`, "skips stock, finds the seller's own photo");
  });

  it("the seller's own SEO fields win", () => {
    const m = shopPreviewMetadata({ ...shop, seo: { siteTitle: "Nena's", metaDescription: "Fresh daily", openGraph: { imageUrl: "https://cdn.example.com/og.jpg" }, robots: { index: false } } }, BASE);
    assert.equal(m.title, "Nena's");
    assert.equal(og(m).title, "Nena's");
    assert.equal(og(m).description, "Fresh daily");
    assert.equal(og(m).images?.[0]?.url, "https://cdn.example.com/og.jpg");
    assert.deepEqual(m.robots, { index: false, follow: true });
  });

  it("a product card: the product's own name, price and photo, not the shop's", () => {
    const m = productPreviewMetadata(shop, { slug: "puto", title: "Puto Cheese (12 pcs)", price: 180, compareAtPrice: 220, shortDescription: "Malambot, may keso", image: "/uploads/products/t1/puto.jpg" }, BASE);
    assert.equal(og(m).title, "Puto Cheese (12 pcs) · ₱180 (was ₱220)");
    assert.equal(og(m).description, "Malambot, may keso");
    assert.equal(og(m).url, `${BASE}/aling-nena/products/puto`);
    assert.equal(og(m).images?.[0]?.url, `${BASE}/uploads/products/t1/puto.jpg?w=1200`);
    assert.match(String(m.title), /— Aling Nena's Kakanin$/);
    const noPhoto = productPreviewMetadata(shop, { slug: "x", title: "Kutsinta", price: 99.5 }, BASE);
    assert.equal(og(noPhoto).images?.[0]?.url, `${BASE}/uploads/products/t1/logo.png?w=1200`, "falls back to the shop's photo");
    assert.equal(og(noPhoto).title, "Kutsinta · ₱99.50");
    assert.match(og(noPhoto).description, /^Kutsinta from Aling Nena's Kakanin/);
  });

  it("long text is cut at a word with an ellipsis; pesos read naturally", () => {
    assert.equal(clip("one two three four five", 12), "one two…");
    assert.equal(clip("short", 50), "short");
    assert.equal(previewPeso(1500), "₱1,500");
    assert.equal(previewPeso(99.5), "₱99.50");
  });
});
