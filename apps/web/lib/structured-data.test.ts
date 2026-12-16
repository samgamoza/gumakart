/** Google data: real price, stock and verified-review ratings only; sitemaps escape seller text. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { productJsonLd, shopJsonLd } from "./structured-data";
import { PUBLIC_PAGES, sitemapIndexXml, urlSetXml } from "./sitemap";
import { safeJsonLd } from "../components/storefront/storefront-json-ld";

const BASE = "https://kart.guma.one";
const shop = { slug: "aling-nena", name: "Aling Nena's Kakanin", tagline: "Bibingka tuwing umaga", logoUrl: "/uploads/products/t1/logo.png" };
const puto = { id: "p-1", slug: "puto", title: "Puto Cheese", shortDescription: "Malambot", price: 180, image: "/uploads/products/t1/puto.jpg" };
type Offer = { "@type": string; price?: string; lowPrice?: string; highPrice?: string; offerCount?: number; availability: string; priceCurrency: string; seller: { name: string } };

describe("product data for Google", () => {
  it("a product: real name, price in pesos, in stock, the seller, its own photo, no rating without reviews", () => {
    const d = productJsonLd(shop, puto, BASE);
    const offer = d.offers as Offer;
    assert.equal(d["@type"], "Product");
    assert.equal(d.name, "Puto Cheese");
    assert.deepEqual(d.image, [`${BASE}/uploads/products/t1/puto.jpg?w=1200`]);
    assert.equal(d.url, `${BASE}/aling-nena/products/puto`);
    assert.equal(offer["@type"], "Offer");
    assert.equal(offer.price, "180.00");
    assert.equal(offer.priceCurrency, "PHP");
    assert.equal(offer.availability, "https://schema.org/InStock");
    assert.equal(offer.seller.name, "Aling Nena's Kakanin");
    assert.equal(d.aggregateRating, undefined, "no reviews → no rating");
  });

  it("a rating only from verified reviews, rounded to one decimal", () => {
    const d = productJsonLd(shop, { ...puto, rating: { average: 4.666, count: 3 } }, BASE);
    assert.deepEqual(d.aggregateRating, { "@type": "AggregateRating", ratingValue: "4.7", reviewCount: 3, bestRating: "5", worstRating: "1" });
    assert.equal(productJsonLd(shop, { ...puto, rating: { average: 0, count: 0 } }, BASE).aggregateRating, undefined);
  });

  it("sold out, pre-order and size options with different prices", () => {
    assert.equal((productJsonLd(shop, { ...puto, available: false }, BASE).offers as Offer).availability, "https://schema.org/OutOfStock");
    assert.equal((productJsonLd(shop, { ...puto, preorderShipDate: "2027-01-10" }, BASE).offers as Offer).availability, "https://schema.org/PreOrder");
    const sizes = productJsonLd(shop, { ...puto, variants: [{ price: 180, available: true }, { price: 320, available: false }] }, BASE).offers as Offer;
    assert.equal(sizes["@type"], "AggregateOffer");
    assert.equal(sizes.lowPrice, "180.00");
    assert.equal(sizes.highPrice, "320.00");
    assert.equal(sizes.offerCount, 2);
    assert.equal(sizes.availability, "https://schema.org/InStock", "one size in stock is enough");
    const allOut = productJsonLd(shop, { ...puto, variants: [{ price: 180, available: false }] }, BASE).offers as Offer;
    assert.equal(allOut.availability, "https://schema.org/OutOfStock");
  });

  it("never a design-default stock photo; no photo → no image field", () => {
    const d = productJsonLd(shop, { ...puto, image: "https://images.unsplash.com/photo-1556742049?w=600&q=80" }, BASE);
    assert.equal(d.image, undefined);
  });

  it("the shop: an online store with its own logo and tagline", () => {
    const d = shopJsonLd(shop, BASE);
    assert.equal(d["@type"], "OnlineStore");
    assert.equal(d.url, `${BASE}/aling-nena`);
    assert.equal(d.logo, `${BASE}/uploads/products/t1/logo.png?w=1200`);
    assert.equal(d.description, "Bibingka tuwing umaga");
    assert.equal(shopJsonLd({ slug: "x", name: "X" }, BASE).logo, undefined);
  });

  it("seller text can't break out of the script tag", () => {
    const out = safeJsonLd(productJsonLd(shop, { ...puto, title: "</script><script>alert(1)</script>" }, BASE));
    assert.ok(!out.includes("</script>"), out);
    assert.equal((JSON.parse(out) as { name: string }).name, "</script><script>alert(1)</script>");
  });
});

describe("sitemaps", () => {
  it("index and url sets are escaped, with dates when known", () => {
    const idx = sitemapIndexXml([{ loc: `${BASE}/sitemap-pages.xml` }, { loc: `${BASE}/a&b/sitemap.xml`, lastModified: new Date("2026-12-01T00:00:00Z") }]);
    assert.match(idx, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<sitemapindex /);
    assert.ok(idx.includes("<loc>https://kart.guma.one/a&amp;b/sitemap.xml</loc>"));
    assert.ok(idx.includes("<lastmod>2026-12-01T00:00:00.000Z</lastmod>"));
    assert.equal((idx.match(/<sitemap>/g) ?? []).length, 2);
    const set = urlSetXml([{ loc: `${BASE}/` }]);
    assert.ok(set.includes("<urlset ") && set.includes(`<loc>${BASE}/</loc>`) && !set.includes("<lastmod>"));
  });

  it("GumaKart's public pages are listed; demo and private pages are not", () => {
    assert.ok(PUBLIC_PAGES.includes("/pricing"));
    for (const hidden of ["/model", "/kart", "/frontend1", "/account", "/c"]) assert.ok(!(PUBLIC_PAGES as readonly string[]).includes(hidden), hidden);
  });
});
