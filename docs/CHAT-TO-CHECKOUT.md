# Chat-to-checkout on Messenger (Phase 2)

A buyer messages the shop's Facebook Page or Instagram ("pabili po ng red, medium"). The AI closer answers with real
stock and prices and sends a pre-filled checkout link, or asks, offers an alternative, or hands the chat to the seller.

## What's in place

| Piece | Where |
|---|---|
| Messenger / Instagram webhook (signed), threads, push to the seller | `apps/admin/app/api/webhooks/meta/route.ts` |
| AI closer: tools for inventory, delivery quote, checkout link, handoff; price and stock grounding | `packages/ai/src/agents/taglish-closer.ts`, `apps/admin/lib/social-automation.ts` |
| **Stock guard on AI links (new)**: one in-stock option per line, in a quantity that's there | `packages/db/src/types/chat-link-guard.ts`, used by `createPrefilledChatCheckoutLink` |
| Seller drafts: suggested replies, one-tap quick links (`ai_draft`) | `apps/admin/app/api/inbox/[threadId]/suggest-replies`, `quick-reply`, `messages` |
| Manual link sharing (works without Page permissions) | `/checkout-links` in admin, buyer page `/c/{code}` |
| Comment-to-DM, cart recovery nudge, "Switch to COD" | `apps/admin/lib/social-automation.ts` |

The closer runs on Pro Live / Enterprise Vibe with the account's closer set to auto. Other shops use the seller drafts.
The AI stays quiet for 15 minutes after the seller types in a chat, and stops on a chat after a handoff.

## The stock guard

Before, a link for a product with several options and no option chosen silently used the first option, and nothing
checked stock. Now the link is refused with a reason and the real options, and the AI is told what to do:

| Reason | When | The AI then |
|---|---|---|
| `variant_required` | Several options, none chosen | Asks which, listing only in-stock options |
| `variant_not_found` | Option isn't one of the product's | Uses an option from the list |
| `out_of_stock` | Chosen option has none left | Offers in-stock options, or another product or the seller if none |
| `not_enough_stock` | Quantity over what's left (tracked stock) | Says how many are left and asks |

A refused link never becomes the chat's link and doesn't start the recovery timer. "Switch to COD" goes through the
same check, so a link whose item sold out in the meantime hands the chat to the seller.

Tests: `packages/db/src/types/chat-link-guard.test.ts` (unit) and the Phase 2 case in
`packages/db/src/social-automation.test.ts` (needs local Postgres: `pnpm db:up`).

## Live acceptance test (still to do, needs a real test Page)

1. In the Meta app, subscribe a test Page to `messages`, `messaging_postbacks` and `feed`. Callback
   `https://admin.guma.one/api/webhooks/meta`, with `META_APP_SECRET` and `META_VERIFY_TOKEN` set on the admin Worker.
2. Connect the Page in admin → Channels for a test shop on Pro Live; set the closer to auto.
3. Give the shop a product with options (e.g. Red / M in stock, Red / L at 0 stock) and COD on.
4. From a test buyer account:
   - "Pabili po ng red M, 1 pc, COD": expect a link for Red / M, quantity 1. Open it and place the order.
   - "Pabili po ng shirt": expect a question about which option, listing only in-stock ones.
   - "Red L po": expect "out of stock" plus the in-stock options.
   - "Wholesale 50 pcs": expect a handoff and a push to the seller.
5. Record the results in this file.
