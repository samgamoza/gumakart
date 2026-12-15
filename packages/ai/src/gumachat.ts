/**
 * GumaChat: the buyer-facing AI inside GumaKart (decided 15 December 2026). It is three jobs,
 * and this file is the one place to import its brain from:
 *
 *   Messenger     one gateway for Messenger, Instagram and WhatsApp
 *                 (apps/admin/app/api/webhooks/*, packages/services/src/channels).
 *   Closer        answers buyers in Taglish from the shop's real catalog, stock and delivery
 *                 quotes, and sends the checkout link. Exported below.
 *   Orchestrator  moves each chat's deal as links and orders change, nudges an unpaid cart,
 *                 and asks for a review after delivery
 *                 (packages/db/src/queries/deals.ts, apps/admin/lib/social-automation.ts).
 *
 * GUMA Workspace is the other AI in GumaKart: back-office work on the shop itself (marketing,
 * SEO, pricing). It is not exported here. Map and status: docs/GUMACHAT-LAYER-2026-12.md.
 */
export * from "./agents/taglish-closer";
export { writeCartNudge, templateNudge, sanitizeNudge, offerCodSwitch, buildNudgePrompt, type NudgeInput } from "./agents/cart-nudge";
export { parseReviewRating, reviewBodyFrom, reviewPromptText, reviewPhotoAckText, reviewThanksText } from "./review-loop";
export { matchCommentTrigger, pickPublicReply, expandKeyword, normalizeCommentText } from "./comment-triggers";
