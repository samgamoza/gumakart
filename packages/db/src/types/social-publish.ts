/**
 * Studio auto-posting, phase 1 — pure rules (no I/O), shared by the API, the cron publisher and tests.
 * See docs/STUDIO-AUTOPOST-PLAN.md.
 *
 * Human-led: a post only reaches "scheduled" through an explicit approval by a signed-in person, and every
 * edit after approval sends it back to "approved" without a time, so what publishes is what was approved.
 */

import type { PublishKind, PublishState } from "../schema/index";

export type { PublishKind, PublishState };

export const PUBLISH_MAX_ATTEMPTS = 3;
/** A run that claimed a post and never finished: treat as failed after this long (never retried). */
export const PUBLISH_STUCK_MS = 10 * 60_000;
/** Earliest a post can be scheduled, so there's time to cancel. */
export const PUBLISH_MIN_LEAD_MS = 2 * 60_000;
/** Furthest ahead a post can be scheduled. */
export const PUBLISH_MAX_AHEAD_MS = 60 * 24 * 3_600_000;
export const CAPTION_MAX = { facebook: 5000, instagram: 2200 } as const;
export const CAROUSEL_MAX = 10;

export type PublishPlatform = "facebook" | "instagram";

/** Which transitions the seller (UI/API) may ask for. The cron owns publishing → published/failed. */
const SELLER_TRANSITIONS: Record<PublishState, PublishState[]> = {
  approved: ["scheduled", "cancelled"],
  scheduled: ["approved", "cancelled"],
  publishing: [],
  published: [],
  failed: ["approved", "scheduled", "cancelled"],
  cancelled: ["approved"],
};

export function canSellerMove(from: PublishState | null, to: PublishState): boolean {
  // Posts saved before publishing existed (publish_state NULL) can be approved or scheduled directly.
  if (from === null) return to === "approved" || to === "scheduled";
  return SELLER_TRANSITIONS[from].includes(to);
}

/** Editable while nobody is publishing it and it isn't live yet. */
export function isEditable(state: PublishState | null): boolean {
  return state === null || state === "approved" || state === "scheduled" || state === "failed" || state === "cancelled";
}

export interface PostDraft {
  platform: PublishPlatform;
  kind: PublishKind;
  caption: string;
  mediaUrls: string[];
  linkUrl?: string | null;
}

export type DraftProblem =
  | "caption_empty"
  | "caption_too_long"
  | "media_missing"
  | "media_unexpected"
  | "too_many_images"
  | "instagram_needs_media"
  | "reel_facebook_only_video"
  | "link_invalid";

export const DRAFT_PROBLEM_TEXT: Record<DraftProblem, string> = {
  caption_empty: "Write a caption first.",
  caption_too_long: "The caption is too long for this platform.",
  media_missing: "Add the photo or video for this post.",
  media_unexpected: "A text post can't have media. Choose Photo or Video instead.",
  too_many_images: `A carousel can have up to ${CAROUSEL_MAX} images.`,
  instagram_needs_media: "Instagram posts need a photo or video.",
  reel_facebook_only_video: "A reel needs exactly one video.",
  link_invalid: "The link must start with https://.",
};

/** What Meta will refuse, checked before we ever try. Empty array = fine. */
export function checkDraft(d: PostDraft): DraftProblem[] {
  const out: DraftProblem[] = [];
  const caption = d.caption.trim();
  if (!caption && d.kind === "text") out.push("caption_empty");
  if (caption.length > CAPTION_MAX[d.platform]) out.push("caption_too_long");
  const n = d.mediaUrls.length;
  if (d.kind === "text") {
    if (n > 0) out.push("media_unexpected");
    if (d.platform === "instagram") out.push("instagram_needs_media");
  }
  if ((d.kind === "photo" || d.kind === "video") && n !== 1) out.push(n === 0 ? "media_missing" : "too_many_images");
  if (d.kind === "carousel") {
    if (n < 2) out.push("media_missing");
    if (n > CAROUSEL_MAX) out.push("too_many_images");
  }
  if (d.kind === "reel" && n !== 1) out.push("reel_facebook_only_video");
  if (d.linkUrl && !/^https:\/\/[^\s]+$/i.test(d.linkUrl.trim())) out.push("link_invalid");
  return out;
}

export type ScheduleProblem = "too_soon" | "too_far";

export function checkScheduleTime(at: Date, now: Date = new Date()): ScheduleProblem | null {
  const diff = at.getTime() - now.getTime();
  if (!Number.isFinite(diff) || diff < PUBLISH_MIN_LEAD_MS) return "too_soon";
  if (diff > PUBLISH_MAX_AHEAD_MS) return "too_far";
  return null;
}

/** Retry delay after a temporary failure: 2, 8, 30 minutes. */
export function retryDelayMs(attempt: number): number {
  return [2, 8, 30][Math.min(Math.max(attempt, 1), 3) - 1]! * 60_000;
}

/**
 * Meta errors that will not fix themselves (bad token, missing permission, rejected media) — fail at once
 * instead of retrying. Codes from the Graph API: 190 token, 10/200-299 permissions, 100 bad parameter,
 * 368 policy block, 9004/2207xxx media rejected.
 */
export function isPermanentPublishError(code: number | null | undefined): boolean {
  if (code == null) return false;
  if (code === 190 || code === 10 || code === 100 || code === 368) return true;
  if (code >= 200 && code <= 299) return true;
  if (code === 9004 || (code >= 2207000 && code <= 2207999)) return true;
  return false;
}

/** Prices per product when the seller approved the post (stored with it). */
export type PriceSnapshot = Record<string, number[]>;

export function priceSnapshot(products: Array<{ id: string; prices: number[] }>): PriceSnapshot {
  return Object.fromEntries(products.map((p) => [p.id, [...p.prices].sort((a, b) => a - b)]));
}

/** Facts about the catalog at publish time, gathered by the caller. */
export interface PublishTimeFacts {
  productIds: string[];
  /** Every product the post links, as it is right now. Missing = deleted. */
  products: Array<{ id: string; title: string; active: boolean; inStock: boolean; prices: number[] }>;
  /** Taken at approval. A product missing from it (older post) is not price-checked. */
  approvedPrices: PriceSnapshot;
}

export type PublishBlock = {
  code: "product_missing" | "product_inactive" | "product_sold_out" | "price_changed";
  text: string;
};

const samePrices = (a: number[], b: number[]) => {
  const x = [...a].sort((m, n) => m - n).map((v) => Math.round(v * 100));
  const y = [...b].sort((m, n) => m - n).map((v) => Math.round(v * 100));
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

/**
 * A post can sit for days. Right before publishing, every linked product must still exist, be active and in
 * stock, and cost what it did when the seller approved the post (so a caption written around a price, or a
 * promo, never goes out after the price moved). Fail closed: the seller is told and nothing goes out.
 */
export function checkPublishTime(f: PublishTimeFacts): PublishBlock | null {
  for (const id of f.productIds) {
    const p = f.products.find((x) => x.id === id);
    if (!p) return { code: "product_missing", text: "A product in this post was deleted." };
    if (!p.active) return { code: "product_inactive", text: `“${p.title}” is hidden from your shop.` };
    if (!p.inStock) return { code: "product_sold_out", text: `“${p.title}” is sold out.` };
    const then = f.approvedPrices[id];
    if (then && !samePrices(then, p.prices)) {
      return { code: "price_changed", text: `The price of “${p.title}” changed after you approved this post. Check the caption and approve it again.` };
    }
  }
  return null;
}
