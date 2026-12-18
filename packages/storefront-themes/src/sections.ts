/**
 * Shop sections: the blocks between a template's header and footer, which the seller
 * can move up or down and hide in the My shop editor. Each template lists its own
 * blocks here in their default order; the storefront renders them in the seller's order.
 *
 * Templates not listed here (palenke, experience, the default themed home) keep a
 * fixed layout for now.
 */

export interface ShopSectionDef {
  id: string;
  label: string;
  /** Sells products. At least one of these always stays visible. */
  products?: boolean;
}

/** What the seller saved: an order, and which blocks are hidden. */
export interface ShopSectionSetting {
  id: string;
  hidden?: boolean;
}

const hero = { id: "hero", label: "Top banner" } as const;
const products = { id: "products", label: "Products", products: true } as const;
const categories = { id: "categories", label: "Categories" } as const;
const about = { id: "about", label: "About us" } as const;
const services = { id: "services", label: "What we offer" } as const;
const features = { id: "features", label: "Why buy from us" } as const;

export const RENDERER_SECTIONS = {
  aircon: [hero, about, services, products, { id: "quote", label: "Ask for a quote" }],
  bloom: [hero, products],
  carserv: [hero, services, products, { id: "booking", label: "Book a visit" }],
  electro: [hero, services, products],
  foodmart: [hero, categories, products],
  fruitables: [
    hero,
    features,
    products,
    { id: "promos", label: "Promo cards" },
    { id: "scroll", label: "Product carousel", products: true },
    { id: "banner", label: "Promo banner" },
  ],
  furnish: [hero, products, { id: "newsletter", label: "Sign-up box" }],
  haircut: [
    hero,
    about,
    { id: "services", label: "What we offer", products: true },
    { id: "pricing", label: "Prices", products: true },
  ],
  kaira: [
    hero,
    features,
    { id: "categoryBanners", label: "Category banners" },
    { id: "newArrivals", label: "New arrivals", products: true },
    { id: "collection", label: "Collection banner" },
    { id: "bestSellers", label: "Best sellers", products: true },
  ],
  mellow: [hero, about, { id: "rooms", label: "Rooms", products: true }, { id: "gallery", label: "Photo gallery" }, services],
  ministore: [
    hero,
    services,
    { id: "products", label: "Products", products: true },
    { id: "featured", label: "Featured products", products: true },
    { id: "saleBanner", label: "Sale banner" },
  ],
  motto: [hero, categories, products],
  organic: [hero, categories, products],
  sarab: [hero, { id: "marquee", label: "Moving text strip" }, { id: "menu", label: "Menu", products: true }],
  specialty: [
    { id: "hero", label: "Main product", products: true },
    { id: "secondary", label: "More options", products: true },
    about,
  ],
  studio: [hero, about, { id: "packages", label: "Packages", products: true }],
  stylish: [hero, { id: "promo", label: "Promo banner" }, products, { id: "collection", label: "Collection banner" }],
  "sweet-kitchen": [hero, products],
  waggy: [hero, categories, products, services],
  zay: [hero, categories, products],
} as const satisfies Record<string, readonly ShopSectionDef[]>;

export type SectionRenderer = keyof typeof RENDERER_SECTIONS;
export type SectionIdOf<R extends SectionRenderer> = (typeof RENDERER_SECTIONS)[R][number]["id"];

export function sectionsForRenderer(renderer: string | null | undefined): readonly ShopSectionDef[] | null {
  if (!renderer || !(renderer in RENDERER_SECTIONS)) return null;
  return RENDERER_SECTIONS[renderer as SectionRenderer];
}

/** Cleans saved JSON: known shape only, no repeats, at most 40 entries. */
export function normalizeSectionSettings(input: unknown): ShopSectionSetting[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: ShopSectionSetting[] = [];
  for (const raw of input.slice(0, 40)) {
    if (!raw || typeof raw !== "object") continue;
    const id = (raw as { id?: unknown }).id;
    if (typeof id !== "string" || !/^[A-Za-z][\w-]{0,39}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push((raw as { hidden?: unknown }).hidden === true ? { id, hidden: true } : { id });
  }
  return out;
}

export interface OrderedShopSection extends ShopSectionDef {
  hidden: boolean;
}

/**
 * The template's blocks in the seller's order. Blocks the seller never placed (new in
 * the template, or from a different template) keep their default spot after the block
 * that comes before them. Ids the template doesn't have are ignored. If every block
 * that sells products is hidden, the first one is shown again.
 */
export function orderShopSections(
  defs: readonly ShopSectionDef[],
  saved: readonly ShopSectionSetting[] | null | undefined
): OrderedShopSection[] {
  const byId = new Map(defs.map((d) => [d.id, d]));
  const settings = normalizeSectionSettings(saved ?? []).filter((s) => byId.has(s.id));
  const hidden = new Set(settings.filter((s) => s.hidden).map((s) => s.id));

  const order: string[] = settings.map((s) => s.id);
  defs.forEach((def, index) => {
    if (order.includes(def.id)) return;
    const before = defs.slice(0, index).reverse().find((d) => order.includes(d.id));
    order.splice(before ? order.indexOf(before.id) + 1 : 0, 0, def.id);
  });

  const result = order.map((id) => ({ ...byId.get(id)!, hidden: hidden.has(id) }));
  if (!result.some((s) => s.products && !s.hidden)) {
    const first = result.find((s) => s.products);
    if (first) first.hidden = false;
  }
  return result;
}
