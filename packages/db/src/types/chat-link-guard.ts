/**
 * Phase 2 (chat-to-checkout): check the items of an AI checkout link against real stock — in code,
 * never by the model.
 *
 * A link may only be made when every line names exactly one option that is in stock in that
 * quantity. Otherwise the AI gets a reason plus the real options, so it can ask the buyer
 * (which option?), offer an alternative (other options in stock), or hand the chat to the seller.
 * Without this, a missing option silently became the product's first option.
 */

export interface GuardVariant {
  variantId: string;
  title: string;
  price: number;
  inStock: boolean;
  /** Exact units left — only when the shop tracks stock. */
  stockLeft: number | null;
}

export interface GuardProduct {
  productId: string;
  title: string;
  variants: GuardVariant[];
}

export interface GuardItem {
  productId: string;
  variantId?: string | null;
  quantity: number;
}

export interface GuardOption {
  variant_id: string;
  title: string;
  price: number;
  stock_left?: number;
}

export type ChatLinkGuardReason = "invalid_items" | "variant_required" | "variant_not_found" | "out_of_stock" | "not_enough_stock";

export type ChatLinkGuardResult =
  | { ok: true; items: Array<{ productId: string; variantId: string; quantity: number }> }
  | {
      ok: false;
      reason: ChatLinkGuardReason;
      message: string;
      productId?: string;
      productTitle?: string;
      /** In-stock options of that product the buyer can pick instead (empty: none left). */
      options?: GuardOption[];
      stockLeft?: number;
    };

const toOption = (v: GuardVariant): GuardOption => ({
  variant_id: v.variantId,
  title: v.title,
  price: v.price,
  ...(v.stockLeft !== null ? { stock_left: v.stockLeft } : {}),
});

/** A product with one active option needs no choice; that option is used. */
export function checkChatLinkItems(items: GuardItem[], inventory: GuardProduct[]): ChatLinkGuardResult {
  if (!items.length) return { ok: false, reason: "invalid_items", message: "No items. Check inventory first and use its product_id / variant_id." };
  const byId = new Map(inventory.map((p) => [p.productId, p]));
  const resolved: Array<{ productId: string; variantId: string; quantity: number }> = [];

  for (const item of items) {
    const product = byId.get(item.productId);
    if (!product || !product.variants.length) {
      return { ok: false, reason: "invalid_items", message: "That product isn't for sale right now. Check inventory again or ask the buyer.", productId: item.productId };
    }
    const inStockOptions = product.variants.filter((v) => v.inStock).map(toOption);
    const base = { productId: product.productId, productTitle: product.title, options: inStockOptions };

    let variant: GuardVariant | undefined;
    if (item.variantId) {
      variant = product.variants.find((v) => v.variantId === item.variantId);
      if (!variant) {
        return { ok: false, reason: "variant_not_found", message: `That option isn't one of ${product.title}'s options. Use a variant_id from the options.`, ...base };
      }
    } else if (product.variants.length === 1) {
      variant = product.variants[0]!;
    } else {
      return {
        ok: false,
        reason: "variant_required",
        message: inStockOptions.length
          ? `${product.title} has several options. Ask the buyer which one (only offer the options listed), then make the link with its variant_id.`
          : `${product.title} is out of stock in every option. Tell the buyer and offer another product or the seller.`,
        ...base,
      };
    }

    if (!variant.inStock) {
      return {
        ok: false,
        reason: "out_of_stock",
        message: inStockOptions.length
          ? `${product.title} (${variant.title}) is out of stock. Offer the options that are in stock, or the seller.`
          : `${product.title} is out of stock in every option. Tell the buyer and offer another product or the seller.`,
        ...base,
      };
    }

    const quantity = Math.min(Math.max(1, Math.round(Number(item.quantity) || 1)), 99);
    // Several lines of the same option count together.
    const already = resolved.filter((r) => r.variantId === variant!.variantId).reduce((n, r) => n + r.quantity, 0);
    if (variant.stockLeft !== null && already + quantity > variant.stockLeft) {
      return {
        ok: false,
        reason: "not_enough_stock",
        message: `Only ${variant.stockLeft} left of ${product.title} (${variant.title}). Ask the buyer if that many is okay.`,
        ...base,
        stockLeft: variant.stockLeft,
      };
    }
    resolved.push({ productId: product.productId, variantId: variant.variantId, quantity });
  }
  return { ok: true, items: resolved };
}
