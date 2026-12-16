/**
 * Product and shop details for Google (schema.org JSON-LD), built only from real shop data:
 * the seller's price and stock, the product's own photo (never a design-default stock photo),
 * and a rating only when verified buyers left reviews. Nothing is invented to win rich results.
 */
import { isStockImage, previewImageUrl, storefrontBase } from "./link-preview";

export interface StructuredShop {
  slug: string;
  name: string;
  tagline?: string | null;
  logoUrl?: string | null;
}

export interface StructuredProduct {
  id: string;
  slug: string;
  title: string;
  shortDescription?: string | null;
  price: number;
  image?: string | null;
  /** false = sold out. Missing = available. */
  available?: boolean;
  preorderShipDate?: string;
  rating?: { average: number; count: number };
  variants?: Array<{ price: number; available: boolean; image?: string }>;
}

type JsonLd = Record<string, unknown>;

const text = (v: string | null | undefined, max: number) => {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

const ownImage = (src: string | null | undefined, base: string) => (isStockImage(src) ? null : previewImageUrl(src, base));

function availability(p: StructuredProduct): string {
  if (p.preorderShipDate) return "https://schema.org/PreOrder";
  const anyVariantInStock = p.variants?.length ? p.variants.some((v) => v.available) : true;
  return p.available === false || !anyVariantInStock ? "https://schema.org/OutOfStock" : "https://schema.org/InStock";
}

const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/** One product, as Google reads it. */
export function productJsonLd(shop: StructuredShop, product: StructuredProduct, base = storefrontBase()): JsonLd {
  const url = `${base}/${shop.slug}/products/${product.slug}`;
  const images = [product.image, ...(product.variants ?? []).map((v) => v.image)]
    .map((src) => ownImage(src, base))
    .filter((u, i, all): u is string => Boolean(u) && all.indexOf(u) === i)
    .slice(0, 5);
  const seller = { "@type": "Organization", name: shop.name, url: `${base}/${shop.slug}` };
  const prices = (product.variants?.length ? product.variants.map((v) => v.price) : [product.price]).filter((n) => Number.isFinite(n) && n > 0);
  const low = prices.length ? Math.min(...prices) : product.price;
  const high = prices.length ? Math.max(...prices) : product.price;
  const offers: JsonLd =
    prices.length > 1 && high > low
      ? { "@type": "AggregateOffer", priceCurrency: "PHP", lowPrice: money(low), highPrice: money(high), offerCount: prices.length, availability: availability(product), url, seller }
      : { "@type": "Offer", priceCurrency: "PHP", price: money(low), availability: availability(product), url, seller };
  const description = text(product.shortDescription, 500);
  const rating = product.rating && product.rating.count > 0 && product.rating.average > 0 ? product.rating : null;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: text(product.title, 150),
    ...(description ? { description } : {}),
    ...(images.length ? { image: images } : {}),
    sku: product.id,
    url,
    offers,
    // Only verified buyers' reviews (published) feed this; no reviews → no rating at all.
    ...(rating
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: (Math.round(rating.average * 10) / 10).toFixed(1), reviewCount: rating.count, bestRating: "5", worstRating: "1" } }
      : {}),
  };
}

/** The shop itself: an online store with its name, link and logo. */
export function shopJsonLd(shop: StructuredShop, base = storefrontBase()): JsonLd {
  const logo = ownImage(shop.logoUrl, base);
  const description = text(shop.tagline, 300);
  return {
    "@context": "https://schema.org",
    "@type": "OnlineStore",
    name: shop.name,
    url: `${base}/${shop.slug}`,
    ...(logo ? { logo } : {}),
    ...(description ? { description } : {}),
  };
}
