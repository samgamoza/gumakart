# COD follow-up (Phase 3)

Unconfirmed COD orders get refused at the door and the seller pays the shipping both ways. Phase 3 adds a
confirmation step before packing, and makes reminders and payment events safe against stale state.

## What happens now

1. A buyer places a **COD delivery** order (storefront or checkout link). If the shop has "Confirm COD orders
   before packing" on (default), the order starts with `cod_confirmation = pending`.
2. The buyer's "order received" SMS says *"I-confirm po dito para ma-pack na: <order link>"*. On the order page
   they see their address and a **Yes, confirm my order** button.
3. The seller sees the order in **Orders → Confirm COD** (and a "COD to confirm" tile on the dashboard), with:
   - **Buyer confirmed**: after a call or text; the order moves to To pack.
   - **Confirmed — pack it**: confirm and mark packed in one tap.
   - **Couldn't reach**: stays in the queue; attempts and the last try are shown.
   - **Text buyer**: opens SMS with a ready Taglish message (order number and amount).
   - **Cancel**: the normal cancel (stock goes back).
4. Packing, booking a rider, adding a courier waybill or marking an unconfirmed COD order shipped is refused with
   "Confirm this COD order with the buyer first". Bulk "Mark packed" skips those orders and says why.

Not asked to confirm: pickup COD (paid at pickup), POS, marketplace imports, non-COD orders, and every order when
the shop turns the setting off (Checkout settings → Basics). Orders already packed aren't pulled back.

## Rules (in code, not the AI)

| Rule | Where |
|---|---|
| `needsCodConfirmation`: open + `cod_due` + `unfulfilled` + pending/unreachable | `packages/db/src/queries/order-state.ts` |
| New "Confirm COD" bucket (`cod_check`) before To pack | `orderBucketOf` |
| `mark_ready` / seller fulfilment updates / courier booking refused while unconfirmed | `planOrderAction`, `bookingBlockedReason` |
| Confirm / couldn't reach: locked row, tenant-scoped, idempotent, written to order history | `packages/db/src/queries/cod-confirmation.ts` |
| Buyer confirm only with the order link's secret token, rate-limited | `apps/web/app/api/orders/cod-confirm` |
| Seller actions (`orders.fulfil` permission) | `apps/admin/app/api/orders/[orderId]/cod` |
| Unpaid reminder re-checks the latest order state right before sending | `isUnpaidReminderStillDue` in `apps/admin/lib/automations.ts` |

Already in place before Phase 3 and still true: order SMS come from order events and never send twice
(`message_log` keys); reminders need consent, carry a stop link and skip 9 PM–8 AM; replayed PayMongo or courier
events are no-ops (`planOrderAction` is lenient for gateway/courier sources); unpaid orders expire and release
stock; To pack / To ship are the packing and dispatch queues.

## Acceptance (from the plan)

- *A paid or cancelled order stops receiving recovery reminders*: candidate query filters by state, and the send
  re-checks the latest state (unit-tested).
- *An unconfirmed COD order is visible before dispatch*: Confirm COD tab and dashboard tile; packing and booking
  refused until confirmed (unit-tested).
- *Repeated provider events leave payment and stock consistent*: a replayed gateway confirmation is a no-op with no
  restock (unit-tested; existing behaviour).

## Rollout

1. `pnpm db:migrate` (migration `0053_cod_confirmation`, additive). Existing open, unpacked COD delivery orders
   join the queue once.
2. Deploy. Sellers who don't want the step turn it off in Checkout settings.

## Not done yet

- A Messenger message asking the buyer to confirm when the order came from a chat (the SMS and order page cover it
  for now).
- An automatic second nudge to the buyer, or auto-cancel after several failed attempts: left to the seller.
- DB-level tests for confirm / couldn't reach need local Postgres; the rules are unit-tested.
