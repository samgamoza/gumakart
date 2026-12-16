import type { Product, Review } from "@/lib/store-data";
import type { DemoProduct, DemoTenant } from "@/lib/demo-data";

/**
 * Real shops never get invented numbers: rating, review count and "sold" stay 0 (hidden by the card)
 * until real data is wired in.
 */
export function toV0Product(product: DemoProduct): Product {
  const hasDeal =
    product.compareAtPrice !== undefined && product.compareAtPrice > product.price;
  const badgeTag = product.tags[0];
  let badge: Product["badge"];
  if (badgeTag?.toLowerCase().includes("deal") || hasDeal) badge = "Deal";
  else if (badgeTag?.toLowerCase().includes("new")) badge = "New";
  else if (badgeTag?.toLowerCase().includes("best")) badge = "Bestseller";

  return {
    id: product.id,
    name: product.title,
    price: product.price,
    originalPrice: product.compareAtPrice,
    image: product.image,
    category: product.categorySlug ?? product.category.toLowerCase(),
    rating: 0,
    reviews: 0,
    sold: 0,
    badge,
  };
}

export interface TenantV0Catalog {
  all: Product[];
  featured: Product[];
  deals: Product[];
  newArrivals: Product[];
  popular: Product[];
  liveProduct: Product | null;
  reviews: Review[];
  categories: Array<{ id: string; label: string; emoji?: string }>;
}

export function buildTenantV0Catalog(tenant: DemoTenant): TenantV0Catalog {
  const all = tenant.products.map(toV0Product);
  const deals = all.filter((p) => p.badge === "Deal" || p.originalPrice);
  const newArrivals = all.filter((p) => p.badge === "New").length
    ? all.filter((p) => p.badge === "New")
    : [...all].reverse().slice(0, 4);
  // No sales data here yet, so "popular" is simply the shop's own order.
  const popular = all.slice(0, 6);
  const featured = all.slice(0, 6);

  const categories =
    tenant.shopCategories.length > 0
      ? [
          { id: "all", label: "All", emoji: "✨" },
          ...tenant.shopCategories.map((c) => ({ id: c.slug, label: c.name })),
        ]
      : [
          { id: "all", label: "All", emoji: "✨" },
          ...[...new Set(tenant.products.map((p) => p.category))].map((name) => ({
            id: name.toLowerCase().replace(/\s+/g, "-"),
            label: name,
          })),
        ];

  // Only real, verified reviews may show; they live in the shop trust bar and /reviews.
  const reviews: Review[] = [];

  return {
    all,
    featured,
    deals: deals.length ? deals.slice(0, 4) : all.slice(0, 4),
    newArrivals: newArrivals.slice(0, 4),
    popular,
    liveProduct: deals[0] ?? all[0] ?? null,
    reviews,
    categories,
  };
}
