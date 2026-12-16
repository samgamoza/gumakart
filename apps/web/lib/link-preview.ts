/**
 * What a shop or product link shows when it's pasted in Messenger, Facebook, WhatsApp or Viber:
 * a title, one line, and a real photo from the shop (never a stock or made-up image: design-default
 * stock photos are skipped, and a card with no photo is better than a stranger's).
 *
 * The seller's own SEO fields win when filled in (Workspace → SEO). Otherwise:
 *  - shop:    "{Shop}", the tagline (or a plain line), and the cover → logo → first product photo
 *  - product: "{Product} · ₱{price}", its description (or a plain line), and its own photo → the shop's
 * Image URLs are absolute (crawlers don't resolve relative ones). Seller uploads come back at 1200 px.
 */
import type { Metadata } from "next";

export interface PreviewShop {
  slug: string;
  name: string;
  tagline?: string | null;
  logoUrl?: string | null;
  coverUrl?: string | null;
  products?: Array<{ image?: string | null }>;
  seo?: {
    siteTitle?: string | null;
    metaDescription?: string | null;
    canonicalUrl?: string | null;
    openGraph?: { title?: string | null; description?: string | null; imageUrl?: string | null } | null;
    twitter?: { title?: string | null; description?: string | null; imageUrl?: string | null; card?: string | null } | null;
    robots?: { index?: boolean; follow?: boolean } | null;
    keywords?: string[] | null;
  } | null;
}

export interface PreviewProduct {
  slug: string;
  title: string;
  price: number;
  compareAtPrice?: number | null;
  shortDescription?: string | null;
  image?: string | null;
}

export function storefrontBase(): string {
  return (process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "https://kart.guma.one").replace(/\/+$/, "");
}

const clean = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();

/** Up to `max` characters, cut at a word, with an ellipsis. */
export function clip(text: string, max: number): string {
  const t = clean(text);
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const atWord = cut.lastIndexOf(" ");
  return `${(atWord > max * 0.5 ? cut.slice(0, atWord) : cut).replace(/[\s,.;:—-]+$/, "")}…`;
}

export function previewPeso(n: number): string {
  const whole = Math.round(n * 100) % 100 === 0;
  return `₱${n.toLocaleString("en-PH", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** An absolute, crawler-friendly image URL, or null for things a preview can't use. */
export function previewImageUrl(src: string | null | undefined, base = storefrontBase()): string | null {
  const s = clean(src);
  if (!s || s.startsWith("data:") || s.startsWith("blob:") || /\.svg($|\?)/i.test(s)) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (!s.startsWith("/")) return null;
  // Seller uploads are resized by our own route; 1200 px suits link cards.
  const sized = /^\/uploads\/products\/[^/?#]+\/[^/?#]+$/.test(s) ? `${s}?w=1200` : s;
  return `${base}${sized}`;
}

/** Design defaults and demo seeds use stock photo sites; a link card must show the seller's own photo. */
export function isStockImage(src: string | null | undefined): boolean {
  return /^https?:\/\/([a-z0-9-]+\.)*(unsplash\.com|pexels\.com|pixabay\.com|placehold\.co|placeholder\.com)\//i.test(clean(src));
}

function firstImage(candidates: Array<string | null | undefined>, base: string): string | null {
  for (const c of candidates) {
    if (isStockImage(c)) continue;
    const url = previewImageUrl(c, base);
    if (url) return url;
  }
  return null;
}

export function shopPreviewImage(shop: PreviewShop, base = storefrontBase()): string | null {
  return firstImage([shop.seo?.openGraph?.imageUrl, shop.coverUrl, shop.logoUrl, ...(shop.products ?? []).map((p) => p.image)], base);
}

/** Metadata for the shop's pages (layout); product pages override it with productPreviewMetadata. */
export function shopPreviewMetadata(shop: PreviewShop, base = storefrontBase()): Metadata {
  const seo = shop.seo ?? {};
  const tagline = clean(shop.tagline);
  const title = clean(seo.siteTitle) || (tagline ? clip(`${shop.name} — ${tagline}`, 70) : `${shop.name} — Shop`);
  const description = clip(clean(seo.metaDescription) || tagline || `Shop ${shop.name} online. Order in a few taps, no app needed.`, 160);
  const url = clean(seo.canonicalUrl) || `${base}/${shop.slug}`;
  const image = shopPreviewImage(shop, base);
  // The card shows the name big and the tagline under it, so don't repeat the tagline in the title.
  const ogTitle = clean(seo.openGraph?.title) || clean(seo.siteTitle) || shop.name;
  const ogDescription = clip(clean(seo.openGraph?.description) || description, 200);
  const twImage = previewImageUrl(seo.twitter?.imageUrl, base) ?? image;
  return {
    title,
    description,
    keywords: seo.keywords?.length ? seo.keywords : undefined,
    alternates: clean(seo.canonicalUrl) ? { canonical: clean(seo.canonicalUrl) } : undefined,
    robots: { index: seo.robots?.index !== false, follow: seo.robots?.follow !== false },
    openGraph: {
      type: "website",
      siteName: shop.name,
      title: ogTitle,
      description: ogDescription,
      url,
      images: image ? [{ url: image, alt: shop.name }] : undefined,
    },
    twitter: {
      card: seo.twitter?.card === "summary" || !twImage ? "summary" : "summary_large_image",
      title: clean(seo.twitter?.title) || ogTitle,
      description: clip(clean(seo.twitter?.description) || ogDescription, 200),
      images: twImage ? [twImage] : undefined,
    },
  };
}

/** Metadata for one product page: its own name, price and photo. */
export function productPreviewMetadata(shop: PreviewShop, product: PreviewProduct, base = storefrontBase()): Metadata {
  const price = previewPeso(product.price);
  const was = product.compareAtPrice && product.compareAtPrice > product.price ? ` (was ${previewPeso(product.compareAtPrice)})` : "";
  const title = clip(`${product.title} · ${price}${was} — ${shop.name}`, 90);
  const ogTitle = clip(`${product.title} · ${price}${was}`, 80);
  const description = clip(clean(product.shortDescription) || `${product.title} from ${shop.name}. Order online, no app needed.`, 160);
  const url = `${base}/${shop.slug}/products/${product.slug}`;
  const image = firstImage([product.image], base) ?? shopPreviewImage(shop, base);
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      siteName: shop.name,
      title: ogTitle,
      description,
      url,
      images: image ? [{ url: image, alt: product.title }] : undefined,
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title: ogTitle,
      description,
      images: image ? [image] : undefined,
    },
  };
}
