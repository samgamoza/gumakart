import { parseReviewRating, reviewBodyFrom, reviewPhotoAckText, reviewThanksText } from "@gumakart/ai";
import {
  addReviewPromptPhotos,
  beginSocialSend,
  completeReviewFromChat,
  findOpenReviewPrompt,
  finishSocialSend,
  getSocialAccountForSend,
  getTenantSettings,
  type SocialPlatform,
} from "@gumakart/db";
import { fetchMetaAttachment, fetchWhatsAppMedia, openToken, sendSocialMessage } from "@gumakart/services";
import { storefrontBaseUrl } from "./links";

/**
 * AI suite Phase 4: the buyer's chat answer to the post-delivery review question.
 * Moved from apps/admin/lib/ai-suite-growth.ts (GumaChat engine slice 3). Saving the buyer's photos
 * needs admin's upload storage, so the caller passes it in; without it the photos are not kept.
 */
export const REVIEW_SENDER = "GumaChat review";

export interface ReviewReplyDeps {
  /** Stores a review photo and returns its URL (admin: saveReviewPhotoBytes). */
  saveReviewPhoto?: (tenantId: string, bytes: Uint8Array) => Promise<{ url: string } | null>;
}

function base(): string {
  return storefrontBaseUrl().replace(/\/$/, "");
}

function absoluteUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^https:\/\//i.test(url)) return url;
  if (url.startsWith("/")) return `${base()}${url}`;
  return null;
}

function accountRef(a: { externalId: string; pageId: string | null; phoneNumberId?: string | null }) {
  return { externalId: a.externalId, pageId: a.pageId, phoneNumberId: a.phoneNumberId ?? null };
}

export interface InboundForReview {
  tenantId: string;
  threadId: string;
  accountId: string;
  platform: SocialPlatform;
  recipientId: string;
  text: string;
  /** Messenger / IG attachment URLs (Meta CDN). */
  attachmentUrls?: string[];
  /** WhatsApp photo media id. */
  waMediaId?: string | null;
}

/**
 * If this chat is waiting on a review answer, take it: stars → publish the verified review +
 * voucher; a photo alone → keep it and ask for the stars. Returns false when the message isn't
 * about the review (it then goes to the AI closer as usual).
 */
export async function handleReviewReply(m: InboundForReview, now = new Date(), deps: ReviewReplyDeps = {}): Promise<boolean> {
  const prompt = await findOpenReviewPrompt(m.tenantId, m.threadId, now);
  if (!prompt) return false;
  const rating = parseReviewRating(m.text);
  const account = await getSocialAccountForSend(m.tenantId, m.accountId);
  const token = account ? await openToken(account.accessTokenSealed) : null;

  const photos: string[] = [];
  const downloads = [
    ...(m.attachmentUrls ?? []).slice(0, 4).map((u) => () => fetchMetaAttachment(u)),
    ...(m.waMediaId && token ? [() => fetchWhatsAppMedia(m.waMediaId!, token)] : []),
  ];
  for (const dl of downloads) {
    const file = await dl();
    const saved = file && deps.saveReviewPhoto ? await deps.saveReviewPhoto(m.tenantId, file.bytes).catch(() => null) : null;
    if (saved) photos.push(absoluteUrl(saved.url) ?? saved.url);
  }
  if (rating === null && !photos.length) return false;

  let reply: string;
  if (rating === null) {
    await addReviewPromptPhotos(m.tenantId, prompt.id, photos);
    reply = reviewPhotoAckText();
  } else {
    const done = await completeReviewFromChat(m.tenantId, prompt.id, { rating, body: reviewBodyFrom(m.text), photos }, now);
    if (done.status !== "reviewed") return done.status === "already";
    const settings = await getTenantSettings(m.tenantId);
    reply = reviewThanksText({ rating, voucher: done.voucher, shopName: settings?.name ?? "the shop" });
  }
  if (account) {
    try {
      const begun = await beginSocialSend({ tenantId: m.tenantId, threadId: m.threadId, kind: "text", body: reply, sentByName: REVIEW_SENDER, aiOrigin: "auto", now });
      const sent = await sendSocialMessage({ platform: m.platform, account: accountRef(account), token, recipientId: m.recipientId, message: { type: "text", text: reply } });
      await finishSocialSend(m.tenantId, m.threadId, begun.messageId, { success: sent.success, externalMessageId: sent.messageId ?? null, mock: sent.mock, error: sent.error ?? null }, reply);
    } catch (error) {
      console.error("[review-loop] reply failed", error);
    }
  }
  return true;
}
