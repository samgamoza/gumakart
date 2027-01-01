import { getFlexShop } from "@gumakart/db";
import { flexError, flexJson, flexPreflight, flexUserId } from "@/lib/flex-http";
import { storefrontUrl } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const OPTIONS = flexPreflight;

/**
 * The signed-in seller's own Guma Kart shop, for GumaFlex to fill in items, prices and order
 * links: products on sale only, each with the address buyers order from. `shop: null` when
 * the account has no active shop. Read only.
 */
export async function GET(request: Request) {
  const userId = await flexUserId(request);
  if (!userId) return flexError(request, 401, "Sign in again.");
  const shop = await getFlexShop(userId);
  if (!shop) return flexJson(request, { shop: null, products: [] });
  return flexJson(request, {
    shop: { name: shop.name, url: storefrontUrl(shop.slug) },
    products: shop.products.map((p) => ({
      id: p.id,
      title: p.title,
      price: p.price,
      hasOptions: p.hasOptions,
      url: storefrontUrl(shop.slug, `/products/${p.slug}`),
      hasPhoto: p.imageUrl !== null,
    })),
  });
}
