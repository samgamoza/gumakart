import { withChannelRef, type SalesChannel } from "@gumakart/db";

/**
 * Storefront links sent in chats. Moved from apps/admin/lib/utils.ts and channels.ts so admin and
 * the GumaChat engine build the same links. Reads NEXT_PUBLIC_STOREFRONT_URL like admin does.
 */
function resolveStorefrontBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "http://localhost:3010";
  // :3000 is often a legacy local process that shares the DB but not uploaded images.
  if (/^https?:\/\/(localhost|127\.0\.0\.1):3000\b/i.test(raw)) return "http://localhost:3010";
  return raw;
}

/** Read on each call: Workers fill process.env per request, not at module load. */
export function storefrontBaseUrl(): string {
  return resolveStorefrontBaseUrl();
}

const base = () => storefrontBaseUrl().replace(/\/$/, "");

/** Public product page, tagged with the channel (and the chat it was sent in). */
export function productShareUrl(shopSlug: string, productSlug: string, channel: SalesChannel, threadId?: string | null): string {
  const url = withChannelRef(`${base()}/${shopSlug}/products/${encodeURIComponent(productSlug)}`, channel);
  return threadId ? `${url}&th=${threadId}` : url;
}

export function checkoutLinkShareUrl(code: string, channel: SalesChannel, threadId?: string | null): string {
  const url = withChannelRef(`${base()}/c/${encodeURIComponent(code)}`, channel);
  return threadId ? `${url}&th=${threadId}` : url;
}

export function shopShareUrl(shopSlug: string, channel: SalesChannel): string {
  return withChannelRef(`${base()}/${shopSlug}`, channel);
}

/** Meta fetches card images itself: they must be public absolute URLs. */
export function publicImageUrl(url: string | null): string | null {
  if (!url) return null;
  if (/^https:\/\//i.test(url)) return url;
  if (url.startsWith("/") && /^https:\/\//i.test(base())) return `${base()}${url}`;
  return null;
}
