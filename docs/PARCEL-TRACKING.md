# Parcel tracking — Phase 1 (waybills, carrier scans, tracking links, exceptions)

Built 2026-11-29. **Not committed, not migrated, not deployed.** Migration: **`0052_parcel_tracking`**
(`MIGRATION_HEAD` bumped). Provider: **17TRACK Tracking API v2.4** (the repo had no tracking provider;
`packages/services/src/delivery/waybill.ts` is a booking aggregator stub, not tracking).

## What a seller can do

- **Orders → a delivery order → Assign own rider → a parcel courier + waybill** (the existing Phase 24 dialog).
  The waybill now also becomes a tracked parcel. The card then shows courier, waybill, status, last scan,
  tracking setup state, **Copy tracking link**, **Copy reply**, **Timeline**, **Retry tracking** (when setup
  failed) and **Fix waybill**. Orders already shipped without a parcel get **+ Add courier waybill and tracking link**.
- **Parcels & tracking** (`/parcels`, new nav item under Delivery): every parcel, a **Needs attention** filter,
  and **Add parcel** for sales closed in chat: a private reference, courier, waybill. No order, checkout or
  storefront needed. Rows link back to their order (`/orders?order=<id>` scrolls to and highlights it).
- **Buyer link** `/t/<token>` on the storefront host (e.g. `https://kart.guma.one/t/…`): courier, tracking number
  (copy), status in English and Tagalog, last update, the scan timeline. Mobile-first, `noindex`.

## Rules (where they live)

| Rule | Code |
|---|---|
| Couriers and 17TRACK keys (J&T PH 100240, LBC 100264, Flash PH 100480, Ninja Van PH 100126, SPX PH 100519, 2GO 100354, GoGo 100421, JRS 101509, Entrego 100822, XDE 100835, PHLPost 16071; "Other courier" = no automatic tracking). Keys checked against 17TRACK's `apicarrier.all.json` on 2026-11-29 | `packages/db/src/types/couriers.ts` |
| 17TRACK sub-status / stage → 7 seller statuses (awaiting first scan, in transit, out for delivery, delivered, failed attempt, returned, unknown). AvailableForPickup → in transit; Exception_NoBody / Rejected → failed attempt; other exceptions → unknown. The carrier's message, code and time are kept | `types/parcel-tracking.ts` `mapSeventeenTrackStatus` |
| Status = recomputed from **all** stored scans in carrier-time order. Delivered stays unless a later "returned"; returned is final; label-created never replaces a real scan. Arrival order and duplicates don't matter | `deriveShipmentStatus` |
| Duplicate scans dropped by `(shipment_id, event_key)`, key = sha256(carrier time + message + place) | `trackingEventKey`, unique index |
| Waybill correction = **new parcel row**; the old one is `replaced_at` (+ `stop_pending` so 17TRACK stops tracking). Webhooks only match live rows, so late events for the old waybill can't touch the new one. The old buyer link follows to the new parcel | `saveOrderShipment`, `correctStandaloneShipment`, `getPublicShipmentByToken` |
| One live parcel per shop + courier + waybill **+ order** (one parcel may carry several orders); saving the same waybill on the same order again returns it; retry reuses the same row and link; 17TRACK "already registered" (-18019901) counts as success and is re-tracked | unique partial index, `adoptTwin`, `registerTrackingNumbers` |
| Registration: tried at once when saved; transient errors (network, 429, 5xx, quota) back off 2→32 min, up to 6 tries, then **failed** (visible, with the reason and Retry). Format / carrier errors and 401 fail at once | `recordRegistrationOutcome`, `apps/admin/lib/parcel-tracking.ts` |
| Exceptions: tracking not set up; setup slow (pending 6 h+, not when the provider simply isn't connected); no first scan 48 h after the waybill was added (only once registered); **no courier update** for 72 h in transit / 36 h out for delivery (worded as a missing update, never "lost" or "problem"); courier-reported issue (lost, damaged, delayed…); failed attempt; returned. SQL twin: `listShipmentExceptions` | `shipmentException` |
| Public page never shows the buyer's address, phone, name, order number or the seller's reference. Carrier text drops "received/signed by …", "consignee: …" and phone-like numbers | `publicScanText`, `getPublicShipmentByToken` |
| Delivery status is **separate** from the order's payment, COD and fulfilment states. Phase 1 doesn't move orders; the seller still marks delivered | (decision) |
| Tenant scope: every seller read/write names `tenant_id`; webhook / cron paths are marked `tenant-scope: system` | `queries/shipments.ts` |

## Server pieces

- **Webhook** `POST https://admin.guma.one/api/webhooks/17track`: verifies the `sign` header =
  sha256(raw body + "/" + key) in constant time, stores TRACKING_UPDATED scans, acknowledges TRACKING_STOPPED.
  Public in `middleware.ts` and in the route audit's allow-list (reason given). 500 on a storage error, so 17TRACK retries.
- **Cron** `/api/cron/tracking`, every 5 min at :x4/:x9 (one-trigger schedule in `lib/cron-schedule.ts`): registration queue,
  a 12-hourly `gettrackinfo` refresh of moving parcels (catches missed pushes), `stoptrack` for replaced waybills.
- **Seller API**: `GET/POST /api/shipments`, `GET/PATCH /api/shipments/[id]`, `POST /api/shipments/[id]/retry`,
  `POST /api/orders/[id]/shipment`. Reads need `orders.view`, writes `orders.fulfil` (`staff-permissions.ts`), and
  each write calls `assertCan` too.
- **Secret**: `SEVENTEEN_TRACK_API_KEY` (admin Worker only; it is the API key **and** the webhook signing key).
  Without it nothing is sent: parcels stay "Setting up tracking…" with the courier's website and are registered
  automatically once the key is set.
- `/t` is a reserved shop slug (`packages/auth/src/slug.ts`).
- `.claude/launch.json` now starts the dev servers with `pnpm --filter` (it used npm workspaces, which this repo doesn't have).

## Verified (2026-11-29)

**Local, not live.** A throwaway PostgreSQL 18 database (scratchpad, port 55432) with every migration through 0052, plus
the admin and storefront dev servers pointed at it with temporary `.env.local` files (since deleted):

- Seller signed in → **Assign own rider → J&T + "780 1234 5678 90"** on a packed order → saved as `7801234567890`,
  card showed "Waiting for first scan" and "Tracking not set up — … no tracking provider key" with the courier website.
- **Parcels → Add parcel** (reference, LBC, `1234-5678-9012`) → "Sold in chat" parcel; Needs attention counted 2.
- **Signed 17TRACK-shaped pushes** to the local webhook, with a local test key: delivered first (1 new), older scans late (2 new),
  full replay (1 new), replay again (0 new), bad signature → **401**. Result: 4 scans, status **delivered** at the
  delivered scan time.
- **Buyer page** (desktop and 375 px): Delivered / Na-deliver na, last update, 4-step timeline; "received by ANA REYES"
  shown as "received by the recipient", rider phone as "•••"; no buyer name, phone, address, order number or seller
  reference on the page; no horizontal overflow.
- **Seller timeline** shows the carrier's messages as sent; the order stayed "Rider booked" (delivery status kept separate).
- **Fix waybill** to `780 5555 6666 77` → new parcel; then a signed late push for the old number → `matched: 0`; the old
  buyer link showed the new waybill with "The shop corrected the tracking number"; the old row has `stop_pending`.
- **One real 17TRACK call:** registering the corrected waybill with the fake local key reached
  `api.17track.net/track/v2.4/register` and got **HTTP 401**, shown on the card as "17TRACK refused the API key (401)" with Retry.

**Tests:** db unit 159 (+24 parcel-tracking), services 100 (+5 17TRACK client), admin 23 (+1 cron), auth 18, route audit 9.
**Integration (local DB):** `src/shipments.test.ts` 8/8: cross-shop ownership (attach, read, retry, correct), duplicate save,
replay + out-of-order, public-page privacy, correction + late events, retry on the same row, unsupported courier.
It caught one real bug (a `Date` inside raw SQL), now fixed. The rest of `test:integration` on a fresh database: 255/275. The 20 failures
are teardown blocked by the security G3 append-only triggers ("order_status_history is append-only") and
date-dependent segment assertions. Those existed before this change (the tests themselves pass) and don't involve parcels.
**Builds:** `next build` for admin and web succeed (`/parcels`, `/api/shipments*`, `/api/webhooks/17track`, `/t/[token]`).
**Lint:** not configured in the repo (`next lint` only offers to set up ESLint).

## Review fixes (2026-11-29, same day)

A review found four confirmed defects and five risks. All are fixed. Migration 0052 was edited in place (it has
not run anywhere outside a throwaway local database):

| # | Finding | Fix |
|---|---|---|
| 1 | One waybill couldn't be on two orders (one parcel, two orders); through Assign rider it failed silently | Unique index now includes `order_id`; the second parcel takes over the first one's registration and scans (no second registration); real duplicates answer 409 "already saved"; Assign rider returns `trackingWarning` and the Orders screen shows it |
| 2 | Parcels saved before the key existed stayed "failed" forever | No key = stays **pending** with `PROVIDER_NOT_CONFIGURED`, rechecked every 6 h, not counted as a try, not in Needs attention; once the key is set the cron re-queues them (`requeueNotConfiguredRegistrations`) |
| 3 | Needs attention only saw the newest 200 parcels | `listShipmentExceptions` selects in SQL over all live parcels (≤500); the Parcels page loads it separately; a test checks SQL and JS rules agree |
| 4 | Lost / damaged / delayed parcels (status unknown) never flagged | New `courier_issue` exception + prepared reply |
| 5 | `POST /api/orders/{id}/shipment` skipped "confirm payment before booking" | Same `bookingBlockedReason` rule as Assign rider for a first booking; corrections on an existing own-courier delivery still allowed |
| 6 | No timeout on 17TRACK calls | 8 s abort, treated as retryable |
| 7 | Rejected webhooks were silent | Logged with the reason (no key / no header / mismatch), at most once a minute per Worker; the tracking cron reports `lastWebhookMinutesAgo` in its run history |
| 8 | Background queries unindexed; refresh never aged out | Partial indexes for refresh, stop queue and attention; refresh skips parcels quiet for 45+ days |
| 9 | Edge cases | Stop-tracking skips numbers another live parcel (any shop) still uses; "already registered" numbers are re-tracked in case they were stopped; buyer page cuts street-level locations to the city (`publicScanLocation`) and says plainly when automatic updates aren't available; pending for 6 h+ (job or provider not getting through) is flagged as `registration_slow` |

Not changed: the courier link is the courier's homepage (per-waybill deep links need verified URL patterns per courier).

**Verified after the fixes (local, fixtures):** db integration `shipments.test.ts` **15/15** on a database rebuilt from all
migrations (7 new regression tests, one per finding); db unit 162, services 102 (+2: timeout, retrack), admin 23, auth 18,
ai 63, route audit 9; admin and web production builds. In the browser: the same J&T waybill saved on two orders through
Assign rider → both cards show the parcel; with no key both read "Setting up tracking… starts once the tracking service
is connected" and Needs attention stays empty; `POST /api/orders/{unpaid}/shipment` → 400 "Confirm the payment before
booking a rider."; two bad-signature pushes → 401 and one log line.

## Still needs live testing

1. **17TRACK account + key:** set `SEVENTEEN_TRACK_API_KEY` on the admin Worker (`wrangler secret put`), and in 17TRACK
   settings set the webhook URL to `https://admin.guma.one/api/webhooks/17track`. Use the dashboard "WebHook test" to confirm
   the signature check (the docs' sample header value was truncated; the algorithm is from their Java sample).
2. **Real waybills from the pilot carriers** (which two carriers do pilot sellers use? J&T and LBC/Flash are assumed): register
   one real waybill each and check (a) the carrier key is accepted with `auto_detection: false`, (b) the scan `sub_status` /
   `stage` values map as expected, and (c) `time_utc` is present (Manila times otherwise).
3. Run migration **0052** on Neon before deploying admin and web (the Orders list fails soft without it, but parcels won't save).
4. Account note: new 17TRACK accounts get a one-time 200 free numbers; each registered waybill counts once.

## Noticed, not changed

- `apps/admin/app/api/webhooks/whatsapp/route.ts` isn't in the admin middleware's public list (only `/api/webhooks/meta` is),
  so WhatsApp Cloud API pushes would be answered "Not signed in". Worth checking before WhatsApp goes live.
- The admin `next.config` loads the root `.env` only for keys not already set, so an `apps/*/.env.local` overrides the
  database URL. Handy for local checks; never commit one.

## Next unfinished item

**Phase 2 — chat-to-checkout on Messenger.** Much of it exists (AI closer, comment-to-DM, product match, prefilled
checkout links from Phases 3 and 26 of the AI suite). The first step is the plan's acceptance test against a real
test Page: an available variant gets a correct link and can be checked out; ambiguous or out-of-stock requests get a
clarification or a handoff. Small follow-ups to Phase 1 that a pilot may ask for: link the shipped SMS to `/t/<token>`
instead of the order page, and let carrier "delivered" move the order's fulfilment state (deliberately off for now).
