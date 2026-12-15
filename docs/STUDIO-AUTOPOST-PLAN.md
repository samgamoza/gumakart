# Guma AI Studio: auto-posting plan

Status: **phase 1 built, not deployed** (2026-12-02). Migration `0054_studio_publishing` is written but not applied. Goal: a seller types one prompt and Guma One drafts the post
(caption, photo or video, checkout link), the seller approves it, and it publishes to their Facebook Page and
Instagram at the time they chose.

## Where we start from

| Already built | Where |
|---|---|
| Meta Page + Instagram connection, Page tokens sealed (AES-GCM) | `social_accounts`, `packages/services/src/channels/meta.ts` |
| Taglish caption writer with claim scrubbing | `packages/ai/src/taglish-copywriter.ts` (`scrubCopyClaims`) |
| Photo and video ad jobs (from product photos, optional voice-over) | `ai_media_jobs`, `/api/ai-media/jobs`, `marketing-studio/*` |
| Checkout links with stock guard | `createPrefilledChatCheckoutLink`, `chat-link-guard.ts` |
| Cron runner, audit log, push to seller, plan tiers | `lib/cron-schedule.ts`, `recordActivity`, `notifySeller`, `getAiSuiteTier` |
| Comment-to-DM on a post | `socialCommentActions`, Meta webhook `feed` |

Not built: publishing to a Page or Instagram, scheduling, an approval queue for posts, prompt-to-post.

## Blockers outside the code

1. **Meta app is not live.** `META_APP_ID/SECRET/VERIFY_TOKEN` aren't set in production and the app hasn't
   passed review, so even the inbox shows "Malapit na". Posting adds new permissions to that review:
   `pages_manage_posts` (Page posts), `instagram_content_publish` (IG posts and Reels), plus the existing
   `pages_read_engagement`, `pages_show_list`, `instagram_basic`. Business verification is required.
   **Everything below can be built and tested in demo mode now; nothing reaches real Pages until review passes.**
2. **Video and photo jobs need the GPU worker** (`GPU_BRIDGE_URL`), which isn't connected in production.
   Posting text + existing product photos does not depend on it.
3. **TikTok** uses a separate Content Posting API with its own audit. Out of scope for v1.

## Principle: human-led

Nothing is published without a person approving that exact post (caption, media, link, time, account).
The AI drafts; the seller decides. Auto-approve is not in v1. If added later, it is opt-in per shop, on higher
plans, and limited to templates the seller approved before.

## Phase 1: schedule and publish (core, ~1.5–2 weeks)

**Data:** new table `social_posts`
- `tenant_id`, `social_account_id`, `platform` (facebook | instagram), `kind` (text | photo | carousel | video | reel)
- `caption`, `media` (refs to our own uploads or `ai_media_jobs` outputs), `link_code` (checkout link), `product_ids`
- `status`: draft → approved → scheduled → publishing → published | failed | cancelled
- `scheduled_at`, `approved_by`, `approved_at`, `published_at`, `external_post_id`, `permalink`
- `attempts`, `last_error`, `idempotency_key` (unique per tenant), `source` (studio | prompt | manual), `ai_generated`

**Publishing adapter** in `packages/services/src/channels/meta-publish.ts`:
- Facebook: `/{page-id}/feed` (text/link), `/{page-id}/photos`, `/{page-id}/videos`, Reels via `/{page-id}/video_reels`.
- Instagram: create a media container (`/{ig-id}/media`), poll until it's ready (video), then `/{ig-id}/media_publish`.
  Carousels: child containers, then a parent.
- Media must be on a public URL Meta can fetch: serve a short-lived signed URL from our R2 uploads, never a
  third-party URL from the browser (reuse `assertMediaOwned`).
- Demo mode records a labeled mock post, like the inbox does today.

**Scheduler:** `/api/cron/social-posts` every minute: claim due `scheduled` rows with a row lock
(`for update skip locked`), publish, store the post id and permalink, retry with backoff (max 3), then mark
`failed` and push the seller. A unique idempotency key per post means a retry never double-posts.

**Checks right before publishing** (a post can sit for days):
- every linked product still exists, still has stock, and the price in the caption still matches the catalog
  (reuse the stock guard; on mismatch → `failed` with a clear reason, seller pushed)
- the account is still connected and the token works
- Meta's daily posting limit for the account isn't reached (check the API's quota endpoint before publishing)

**Seller UI** (admin → Marketing → Posts): calendar and list, compose (account, caption, media, link, time),
an approval step showing exactly what goes out, status and permalink after publishing, cancel/reschedule.

**Comment-to-DM hookup:** a published post's id is registered so "mine" comments on it get the DM flow.

## Phase 2: one prompt to a ready post (~1 week)

"Payday promo for the olive tote, 10% off, Friday 6 PM, FB and IG"
1. A small planner (structured output, validated with zod) picks: products (only from the catalog), offer,
   accounts, time, format.
2. Caption from the existing Taglish copywriter, claims scrubbed; discount only if it matches a real promo or
   the seller confirms it in the draft.
3. Media: existing product photos now; a Studio photo or video job when the GPU worker is live (the post waits
   for the job, then goes to approval).
4. A checkout link for the product or bundle.
5. Lands as a **draft** in the approval queue. Nothing is scheduled until the seller approves.

Text inside a product name or buyer data never becomes an instruction: the planner gets catalog fields as
data, and every output field is checked against the catalog in code.

## Phase 3 (later, separate decision): paid ads

Running ads means spending the seller's money through the Meta Marketing API (`ads_management`, an ad account,
a payment method on Meta). It needs its own design: budgets and caps the seller sets, spend confirmations,
pausing, and reporting. Recommend shipping Phases 1–2 first and deciding this from real usage.

## Plans and limits

- Scheduling and publishing: Growth and up (exact tier per `@gumakart/plans`), with a monthly post cap.
- Prompt-to-post uses AI credits; video uses the existing video credit (`credit_kind = 'video'`).
- Meta's own per-account daily limits apply on top.

## Risks

| Risk | Mitigation |
|---|---|
| Wrong price or sold-out item goes out days later | Re-check catalog and stock at publish time; fail closed |
| Double posting on retry or two cron runs | Row lock + idempotency key + store the external id before marking done |
| Token expired or Page removed | Mark account `needs_reconnect`, fail the post, push the seller |
| AI writes a claim the shop can't back | `scrubCopyClaims`, catalog-only facts, human approval |
| AI-generated realistic video without disclosure | Follow Meta's AI-content labeling rules; verify the current API field before launch |
| Meta review delays | Build in demo mode; keep the marketing pages saying "Rolling out" until live |

## Tests

- Unit: state machine transitions, publish-time checks, idempotency, IG container polling with a fake Graph API.
- Integration (local Postgres): two cron runs on one due post publish it once.
- Live acceptance (after review): test Page + IG account, publish photo, carousel, Reel; schedule one for
  +5 minutes; break the token and confirm the seller is told.

## Order of work

1. Migration `social_posts` + queries + state machine (with tests)
2. `meta-publish.ts` adapter, demo mode first
3. Cron publisher with locking, retries and publish-time checks
4. Admin Posts UI: compose, approve, calendar, status
5. Comment-to-DM registration for published posts
6. Prompt-to-post planner (Phase 2)
7. Submit the new permissions with the Meta app review; live acceptance test

The pages at `/platform/grow` should say "schedule and publish" only once step 7 passes.

## Phase 1 as built (2026-12-02)

Changed from the plan: no new `social_posts` table. Studio already saves posts to `content_queue` and its
comment-to-DM rules point there, so migration `0054_studio_publishing` adds the publishing columns to it.

| Piece | File |
|---|---|
| Migration (additive) + schema | `packages/db/drizzle/0054_studio_publishing.sql`, `schema/index.ts` (`contentQueue`) |
| Rules: transitions, draft checks, schedule window, retries, publish-time check (27 tests) | `packages/db/src/types/social-publish.ts` |
| Queries: drafts, approve (with price snapshot), cancel, claim (`for update skip locked`), published/failed, stuck sweep | `packages/db/src/queries/social-publish.ts` |
| Meta adapter: FB text/photo/carousel/video, IG photo/carousel/reel, demo mode (7 tests) | `packages/services/src/channels/meta-publish.ts` |
| Publisher + cron (every minute) | `apps/admin/lib/social-publish.ts`, `/api/cron/social-posts`, `cron-schedule.ts` |
| API | `/api/social-posts` (GET, POST), `/[postId]` (PATCH), `/[postId]/approve`, `/[postId]/cancel` |
| Seller screen | Marketing Studio → Posts (`/marketing-studio/posts`) |

Decisions made while building:
- The publish-time price check compares each product's prices with a snapshot taken at approval, not the
  peso amounts in the caption (so promo captions like "₱590, now ₱531" aren't blocked).
- A post stuck in `publishing` (run died) becomes `failed` with "check your Page", never retried.
- Guma support staff using support access can't approve posts.
- Facebook reels are posted as Page videos for now.
- No plan gate yet: decide which tier gets publishing before launch.

Still to do: apply the migration, try it end to end in demo mode, integration test (two cron runs → one
publish) against local Postgres, and the Meta app review for `pages_manage_posts` / `instagram_content_publish`.
