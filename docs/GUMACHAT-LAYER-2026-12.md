# GumaChat inside GumaKart

GumaChat is the buyer-facing AI in GumaKart: it talks to buyers in chat and follows each sale
to delivery. Decided on 15 December 2026, when the separate GumaChat app was frozen and its
unique pieces were moved here. GUMA Workspace is the other AI in GumaKart and does back-office
work on the shop itself (marketing, SEO, pricing).

GumaChat is a layer, not a package: its code lives in the packages that already own each
concern, and this page is the map.

## The three jobs

| Job | What it does | Where it lives |
| --- | --- | --- |
| Messenger | Receives Messenger, Instagram and WhatsApp messages, saves each once, replies on the buyer's channel | `apps/admin/app/api/webhooks/*`, `packages/services/src/channels`, `packages/db/src/queries/social-inbox.ts` |
| Closer | Answers in Taglish from the shop's real catalog, stock and delivery quotes; sends the checkout link; hands over to the seller when unsure | `packages/ai/src/agents/taglish-closer.ts` (import from `@gumakart/ai/gumachat`), tools and sending in `apps/admin/lib/social-automation.ts` |
| Orchestrator | Moves each chat's deal as links and orders change, nudges an unpaid cart, asks for a review after delivery | `packages/db/src/queries/deals.ts` (`syncDealsFromOrders`), `apps/admin/lib/social-automation.ts`, `apps/admin/app/api/cron/social-ai` |

## The deal pipeline

One sale with one buyer moves through six steps. `packages/db/src/types/deal-pipeline.ts` is
the only place that knows the order and which moves are legal; every change goes through
`moveDeal` in `packages/db/src/queries/deals.ts`.

| Step | Stage | Set when |
| --- | --- | --- |
| 1 Capture | `NEW_LEAD` | The chat's first deal is made |
| 2 Qualify | `INTERESTED` | The buyer asks about a product the shop sells (AI looks it up), or the seller sends a product card |
| 3 Quote | `QUOTED` | The AI gives the buyer a delivery quote |
| 4 Collect | `PAYMENT_PENDING` | A checkout link is sent in the chat, by the AI or by hand |
| 5 Fulfil | `CLOSED_WON` | The buyer places or pays the order |
| 6 Retain | `FULFILLED` | The order is delivered or completed |
| off the loop | `CLOSED_LOST` | The order is cancelled or voided, or the seller marks the sale lost |

The two-minute chat job (`/api/cron/social-ai`) runs the sync, so a deal moves within two
minutes of the event. The older `social_threads.conversion_status` is kept in step for
existing screens.

## Drafts by default

A newly connected Page, Instagram account or WhatsApp number starts with auto-replies off
(migration `0056_gumachat_drafts_by_default`): GumaChat drafts through "Suggest replies" and the
seller sends. The seller turns auto-replies on per channel in Channels, on plans that include the
closer. Channels connected before 16 December 2026 keep the setting they had.

Not covered by that switch: the 30-minute reminder for an unpaid checkout link and the review
request after delivery still send on their own.

## One buyer, one record

A chat is tied to the shop's customer record (`social_threads.customer_id`) when the buyer
orders from it, or when the seller adds their mobile number in the inbox. Several chats tied
to one customer are that buyer's channels. Phone numbers match in any common spelling
(`packages/db/src/types/chat-identity.ts`). A chat already tied to a customer is never moved to
another one automatically.

## In the inbox

`apps/admin/components/inbox-deal-panel.tsx` shows the six-step rail, the items and total, the
buyer's orders and total spent, and their other channels. The seller can add the buyer's
number, mark a sale lost and reopen it (`/api/inbox/[threadId]/deal`).

## What came from the old GumaChat app

| Piece | Status |
| --- | --- |
| Six-stage deal pipeline and its rules | Here (migration `0055_deal_pipeline`) |
| Cross-channel buyer identity | Here, on the existing chat-to-customer link instead of a separate table |
| Customer 360 panel | Here, in the inbox panel |
| Taglish selling playbook | Here, in the closer's system prompt ("HOW TO SELL") |
| Returning-buyer welcome | Here: the closer is told how many past orders the buyer has |
| Retry-safe reply handling | Already covered here: the two-minute job answers any chat whose last buyer message is unanswered |
| Copilot draft review screen | Not ported. The inbox has "Suggest replies" |
| Few-shot examples | Not ported. They are written for GumaChat's JSON reply format, which this closer does not use |
| Stalled-deal and repeat-order nudges | Not ported. Messenger blocks messages sent more than 24 hours after the buyer's last one, so the channel needs a decision first |
| GumaPay and GumaPrint clients, catalog JSON, delivery rate table, separate signup | Retired. GumaKart's own payments, delivery and catalog replace them |

## Not verified yet

- The database tests in `packages/db/src/deals.test.ts` need the local Postgres this repo's
  integration tests require. They have not been run since the order sync was added.
- The closer's new playbook wording has not been run against a model.
