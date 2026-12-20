# GumaChat engine: GumaChat's worker as GumaKart's AI and messaging backend

Spec · 19 December 2026 · Slices 1–3 built, not deployed

## The decision (19 December 2026)

Sam decided:

- GumaChat's Cloudflare worker becomes the backend engine for GumaKart's buyer-facing AI and messaging.
- Buyer, chat and sale data stay in **GumaKart's database only**. The worker's own 9 tables are retired.
- The AI closer **moves to the engine**. GumaKart's current path stays behind a switch as the fallback until the engine is proven.
- The standalone GumaChat product is saved as a separate copy for later. This spec does not touch that copy.

### What this replaces

The 15 December decision retired GumaChat's worker and put every backend feature in GumaKart. This spec reverses half of it:

- GumaChat's worker comes back, as an engine.
- The rule against two systems answering one Page, or holding two customer records, stays in force.

## What exists today (corrections to the first proposal)

- **GumaKart already replies within seconds.** The Meta and WhatsApp webhooks run the closer right after they answer Meta (`runAfterResponse` → `runCloserForThread`, with a short debounce). The two-minute job (`/api/cron/social-ai`) is a safety net for chats still unanswered.
  - So the engine's gain is **reliability** (retries, a queue that survives a cut-off request, isolation from the console), not speed.
- **GumaKart's closer is the better closer.** `packages/ai/src/agents/taglish-closer.ts`:
  - calls tools against the real catalog, stock and delivery quotes;
  - guards against made-up prices and claims (`unknownPesoAmounts`, `scrubClaims`);
  - runs on the GPU bridge with a cloud fallback;
  - respects drafts-by-default and plan limits.

  GumaChat's `ai-sales-closer.ts` is a single JSON call with none of that. **The engine runs GumaKart's closer, not GumaChat's.** From GumaChat it keeps only the intent and lead-score extraction, as an extra step.

## Shape

```
Meta / WhatsApp ──► engine (workers/gumachat-engine, Hono on Cloudflare)
                     1. verify X-Hub-Signature-256, answer 200 fast
                     2. dedupe by external message id, save the message (GumaKart tables)
                     3. enqueue { tenantId, threadId }
                   ► queue consumer
                     4. runCloserForThread (GumaKart's closer, same lock `closer:<threadId>`)
                     5. reply on the buyer's channel (@gumakart/services channels)
                     6. move the deal (moveDeal) and score intent and lead (new)
GumaKart admin ────► unchanged screens; reads the same tables
```

- **Where it lives:** imported into the GumaKart monorepo as `workers/gumachat-engine`, next to `workers/gpu-bridge`. It uses `@gumakart/db`, `@gumakart/ai` and `@gumakart/services` directly, so there is one schema and one copy of the closer.
  - The GumaChat folder stays as it is: the reference, and the source of the standalone copy.
- **Database:** Neon through the existing Hyperdrive binding `gumakart-db`. When the Neon password rotates, Hyperdrive must be updated too.
- **No double replies:** both paths take the same database lock (`closer:<threadId>`) before answering. Even if the console and the engine both see one message during the switch-over, only one reply goes out.

## What is imported from GumaChat, and what is not

| GumaChat piece | Fate |
| --- | --- |
| Hono app, health route, `deploy-guard.mjs`, fail-closed mode switches | Imported |
| Meta and WhatsApp webhook verification and fast acknowledgement | Imported, writing to GumaKart tables |
| Queue consumer pattern (`message-consumer.ts`), retry and dead-letter handling | Imported, calling GumaKart's closer |
| Intent and lead-score extraction (Zod schema in `ai-sales-closer.ts`) | Imported as an extra step after the reply |
| Canned responses, internal notes, conversation queues and assignment | Imported as **new GumaKart tables and API**; inbox screens in GumaKart admin |
| `followup-cron.ts` stalled-deal and repeat-order nudges | Later. Needs a decision on Meta's 24-hour rule |
| Own schema and clients (`packages/db`, 9 tables) | Not imported |
| `identity-resolver.ts`, `crm-pipeline.ts` | Not imported: GumaKart has `chat-identity.ts` and `deals.ts` |
| `gumapay-client.ts`, `fulfillment-client.ts`, GumaPay webhook | Not imported: those APIs do not exist; GumaKart rails handle payment and couriers |
| `ai-sales-closer.ts` reply generation | Not imported: GumaKart's closer replaces it |
| Standalone web app and landing page | Not imported |

## Switching over

- **Meta allows one webhook URL per app**, so the switch is app-wide, not per shop.
- **The engine becomes the only receiver.** For each tenant it either handles the event itself or forwards the original signed payload to GumaKart admin's existing route. A setting chooses which, per tenant: `chat_engine = admin | engine`, default `admin`.
- **Rollback:** set the tenant back to `admin`, or point Meta's webhook URL back to admin. Nothing in the data model changes either way.
- **Comment events and postbacks** (`handleCommentEvent`, `handleCloserPostback`) are forwarded to admin until they are moved in a later slice.

## Slices

| # | Slice | Done when |
| --- | --- | --- |
| 0 | Standalone copy saved | The VS Code agent has copied GumaChat to a new folder, ideally as a git repository |
| 1 | Import the worker | `workers/gumachat-engine` builds with GumaKart's packages and answers `GET /` with its mode. Deploy stays guarded |
| 2 | Receive and forward | The engine verifies every event and forwards the original signed body to admin. Buyers see no change. It does not save messages yet: admin skips messages already saved, so saving first would stop its replies. Saving moves to the engine per tenant in slice 3 |
| 3 | Queue and closer | For `engine` tenants the queue runs the closer and replies. Measure time-to-reply and failures against admin. Built: see "Slice 3 as built" |
| 4 | Safety net | The unanswered-chat sweep and cart nudges run in the engine for `engine` tenants |
| 5 | New features | Canned replies, notes, queues and assignment, intent and lead score, in the inbox |
| 6 | Retire the old path | Admin's webhook closer path is removed once every tenant is on `engine` |

## Slice 3 as built

- **One closer:** the closer, buyer buttons, review replies and comment-to-DM moved from `apps/admin/lib/social-automation.ts` and `ai-suite-growth.ts` into `packages/chat-runner` (`@gumakart/chat-runner`). Admin re-exports them; only `runAfterResponse` (Next.js `after`) stays in admin.
- **Per-shop switch:** table `chat_engine_settings` (migration 0063), not a column on `ai_suite_settings`: admin reads that table with select-all, so a new column there would break admin until the migration is applied. No row, or `admin`, means admin. If the table is missing, every shop is on admin.
- **Split without changing admin:** for `engine` shops the engine saves the message first, then forwards the whole body. Admin finds those messages already saved and skips them; it answers every other shop as before.
- **Fallbacks:** save fails → admin saves and answers. Queue refuses → the engine answers in the same request. Job keeps failing → dead-letter queue, and admin's unanswered-chat sweep still answers the chat (until slice 4).
- **Measuring:** each answer logs `gumachat-engine.answer` with `handledBy`, `status`, `runMs` and `sinceBuyerMs` (buyer's message to the end of the run).
- **Known gap:** review photos sent to an `engine` shop are not kept (admin's upload storage isn't in the engine). Stars still complete the review. A photo with no stars goes to the closer instead.

## Open questions

1. **Cloudflare plan.** Answered: Queues are on the Workers Free plan since February 2026, at 10,000 operations a day (about 3,300 messages) and 24-hour retention.
2. **Meta app.** Which app and webhook URL GumaKart uses today, and who changes it at switch-over.
3. **Parallel work.** A VS Code session also works in this repository. Agree which of you owns `apps/admin/app/api/webhooks/*`, `apps/admin/lib/social-automation.ts` and the inbox screens while this runs.
4. **Nudges after 24 hours.** Stalled-deal and repeat-order nudges need Meta's message tags or a paid template; decide before they are built.
