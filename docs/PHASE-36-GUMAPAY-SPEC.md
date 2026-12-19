# Phase 36 — GumaPay: auto checkout + payment verification and reconciliation (spec)

Written 2026-12-18, revised the same day to keep auto checkout. Status: **spec only, nothing built.**
Size: **L** (five slices, one review gate each).

Replaces `GumaPay_Cursor_Implementation_Plan.md` (in the frozen GumaChat folder) and the older
`D:\All Apps\GumaPay\GumaPay_Initial_Development_Plan.md`. Both described GumaPay as a separate app
with its own stack. This spec keeps their product rules and drops their stack.

**What GumaPay is.** The payment layer of GumaKart's automation. It runs in the background, with two
layers that together close the loop from "pabili po" to "paid, packing now":

1. **Auto checkout (collect).** When the buyer is ready, GumaChat sends a pre-filled, itemized checkout
   with the right ways to pay: PayMongo (GCash, Maya, QR Ph, card), the shop's own GCash/Maya/bank with
   the order number as reference, a per-order QR Ph code with the amount already filled in, or COD.
   This is the Guma OS promise: the AI takes the order all the way to payment without the seller typing.
2. **Verification and reconciliation (confirm).** GumaPay finds each payment (gateway webhook, the
   seller's own statements, courier COD remittances), matches it to the order, and either marks it paid
   (trusted gateway) or puts it in front of the seller with one tap to confirm. Short, missing and
   reversed payments come back to the chat or the seller, not to a spreadsheet.

There is no separate menu entry. Auto checkout shows up in the chat and on the buyer's checkout page.
Verification shows up as a "found in your statement" line on the order card, a bulk Confirm, and one
reconciliation report.

**The money boundary.** GumaPay builds checkouts and reads payment records; it never becomes the account
the money lands in. Every rail sends the buyer's money either **straight to the shop's own account**
(direct e-wallet/bank, the shop's QR Ph, COD) or **to a licensed gateway** (PayMongo). GumaPay itself never
holds, pools, settles or pays out funds. It never writes to `tenant_wallets`, `tenant_payouts` or
`wallet_ledger_entries` (those belong to GumaKart's PayMongo rail; see decision D6). Building a checkout is
not starting a payment: the buyer still chooses to pay and approves it in their own app.

**North star check.** *Does this make selling through chat easier, faster or more trusted?* Yes. The buyer
gets a ready-to-pay checkout in the chat, and the seller stops opening the GCash app to check each
payment and stops guessing whether the courier remitted all the COD cash.

## Decisions taken (2026-12-18)

| # | Decision | Effect on this spec |
|---|---|---|
| A | GumaPay lives inside GumaKart as a background module, built so it can launch on its own later | Pure engine package with no GumaKart imports, its own Postgres schema, ports for orders and accounts (see Architecture) |
| B | **The seller always confirms.** A match is a proposal and never marks an order paid | The house rule "No auto-reconciled payments without a gateway" (ROADMAP-POLISH) stays. Only the existing `confirm_payment` seller action moves an order to `paid` |
| C | E-wallet/bank matching **and** COD remittance in the first release | Slices 36b and 36c are both in scope |
| E | **Keep GumaPay auto checkout** and put verification on top of it, as one feature | Slice 36e; the GumaChat checkout-link idea is adapted onto GumaKart's checkout links and rails, not dropped |

Decision B and auto checkout fit together: a **gateway** payment (PayMongo webhook) marks the order paid
automatically, as it does today. The seller only confirms payments that went **directly to the shop's own
account**, where the only evidence is a statement line. That is the one place automation stops at a
proposal.

## ⚠ Changes to features that are already built

Everything else in this phase is added alongside what exists. These items change built behaviour and
need Sam's sign-off before their slice starts:

| Built today | What 36 changes | Slice |
|---|---|---|
| Checkout / order page: in PayMongo mode the shop's manual GCash/bank instructions are hidden (PayMongo track, 2026-10-03) | In `both` mode, one page lists every rail the shop has on (PayMongo, Scan to pay, direct transfer, COD) | 36e |
| Cart recovery nudge sends the checkout link again | Adds the per-order QR for the same amount | 36e |
| Order page and payment SMS show the shop's account details | ~~Adds the "put `SUN-0043` in the message" line~~ **Already built** (found 2026-12-18): the order page's direct-transfer panel already says "include `SUN-0043` in the transfer notes". No change | — |
| Order page direct-transfer panel (account name and number, screenshot upload) | Adds a **Scan to pay** QR above the account details, only for shops that tested and turned on their own QR. Everything else in the panel is unchanged | 36e ✅ built |
| To confirm tab lists proofs one by one | Adds a "Found in your statements" group with **Confirm all** (each order still confirmed through `confirm_payment`) | 36b |
| GumaChat's planned GumaPay checkout link (`gumapay-client.ts`, frozen repo) | Rebuilt on GumaKart checkout links; its fictional GumaPay API call and from-scratch QR builder are not ported | 36e |
| PayMongo collects into the platform account and GumaKart pays shops out (`tenant_wallets`, `tenant_payouts`) | **D6, decided:** new shops connect their own PayMongo account by default; the platform account stays for shops already on it until the legal/BSP review allows it. Needs its own build slice (per-shop PayMongo keys, webhook per account, payouts off for those shops) | separate, not 36a–e |

**Not changed:** COD `delivered ⇒ paid` (D3), the PayMongo webhook path, `tenant_wallets`/payouts (D6),
the Phase 35a screenshot check, the deal pipeline order.

## House rules that apply (do not break)

- **Only the seller confirms** (decision B). Cron jobs, the matcher, the vision model and buyers never set
  `paid`. A test asserts that no GumaPay code path calls `confirm_payment`.
- **Evidence ranking:** a gateway webhook (PayMongo) is trusted, as today. A line in the seller's own
  statement is strong evidence and can be proposed. A buyer screenshot (Phase 35a) only helps link a
  line to an order and is never evidence on its own.
- **Money in integer centavos** in the engine; `numeric(12,2)` in the database; never floats.
- **History is not overwritten.** Every match decision writes an `audit_events` line (hash-chained). A
  reversed or rejected match keeps its row with a new status.
- **Tenant scoping on every read and write** (`ab8cd52` CI guard; extend it to the `gumapay` schema).
- **No invented numbers.** Every flag shows the facts behind it ("₱1,200 received, order is ₱1,250"),
  never a score.
- **Never call a payment fake.** The same wording rule as Phase 35.

---

## Exists today (verified 2026-12-18, re-check before building)

| What | Where |
|---|---|
| Order states: payment `unpaid · pending_verification · paid · cod_due · failed · refunded · partially_refunded`; planner and invariants | `packages/db/src/queries/order-state.ts` |
| Order number `<3-letter prefix>-<seq>`, e.g. `SUN-0043` | `packages/db/src/queries/orders.ts` (`orderNumberPrefix`) |
| `payment_transactions` with `reference`, `proof_url`, `verified_by`, `verified_at` | `packages/db/src/schema/index.ts` (~line 954) |
| Shop receiving accounts (GCash, Maya, bank) and manual e-wallet mode | `tenants.settings_json.payments`, `packages/db/src/queries/manual-payments.ts` |
| Buyer proof upload, vision read and comparison, reused-reference check (Phase 35a) | `payment_proof_checks`, `packages/db/src/types/payment-proof.ts`, `apps/admin/lib/payment-checks.ts` |
| Seller **Confirm payment** / **Didn't receive it** on the order card, **To confirm** tab | `apps/admin/components/orders-manager.tsx`, `payment-check-panel.tsx` |
| COD confirmation before packing | `docs/COD-FOLLOW-UP.md`, `needsCodConfirmation` |
| COD amount sent to the courier; BayanGo `delivered` ⇒ order `paid` | `packages/db/src/queries/deliveries.ts`, `docs/BAYANGO-PARTNER-API-CONTRACT.md` |
| Branches and cashiers: `locations`, `registers`, `register_sessions`, `pos_staff` | `packages/db/src/schema/index.ts` |
| Hash-chained `audit_events` | `packages/db/src/schema/index.ts` (~line 1096) |
| Public API keys and outbound webhooks (signed, retried, delivery history) | Phase 15: `webhook_endpoints`, `webhook_events`, `webhook_deliveries` |
| One every-minute cron trigger; jobs chosen in `CRON_JOBS` | `apps/admin/lib/cron-schedule.ts` |
| Private file storage (R2 / Vercel Blob) | `@gumakart/services/object-storage` |
| AI closer sends a pre-filled checkout link (stock-guarded); seller quick links; cart recovery nudge; "Switch to COD" | `packages/ai/src/agents/taglish-closer.ts`, `apps/admin/lib/social-automation.ts`, `docs/CHAT-TO-CHECKOUT.md` |
| PayMongo hosted checkout (GCash, Maya, QR Ph, card), webhook marks paid, refunds | `docs/PAYMONGO-TRACK-2026-10-03.md`, `packages/services/src/payments/` |
| PayMongo collects on the **platform** account, then pays out to shops (`tenant_wallets`, `tenant_payouts`); legal/BSP review still open | `docs/PAYMONGO-TRACK-2026-10-03.md` step 5 |

**Doesn't exist:** anything that reads a statement, records incoming payments that don't come from a
gateway, matches a payment line to an order, tracks partial payments, notices a reversal, or checks a
courier's COD remittance against delivered orders. A COD order is `paid` as soon as it is delivered,
whether or not the cash ever reaches the seller.

## What the GumaPay plan asked for, and where it went

| Plan item | Here |
|---|---|
| Phase 1 monorepo, NestJS, Prisma, Supabase, Redis/BullMQ, Railway | **Dropped.** GumaKart's stack: Next.js, Drizzle, Neon, cron relays, R2 |
| Phase 2 auth, organizations, members, roles, RLS | **Already in GumaKart:** tenants, Guma One sign-in, staff permissions, tenant-scope CI guard. No RLS added |
| Phase 3 orders and references | **Already in GumaKart.** Adds one thing: the order number shown as the payment reference (36b) |
| Phase 4 CSV transaction import | **Slice 36a** |
| Phase 5 receipt OCR, never verifies alone | **Already in GumaKart** (Phase 35a). 36b uses its read reference as a linking key |
| Phase 6 matching, partials, reversals, review queue, reports | **Slices 36b and 36d** |
| Phase 7 Maya, GCash, GoTyme, QR Ph APIs | **Later**, only with authorized access and counsel review. The connector port exists from 36a |
| Phase 8 dashboard | **No separate dashboard.** Surfaces on the order card, the To confirm tab, Reports and one Settings card |
| Phase 9 API keys and webhooks | **Already in GumaKart** (Phase 15). 36d adds GumaPay events |
| Phase 10 subscriptions | **Already in GumaKart** (`subscription_tiers`, plan caps) |
| COD reconciliation (not in the plan, in BRAND.md) | **Slice 36c** |
| GumaChat's GumaPay checkout link | **Kept as GumaPay auto checkout (36e)**, built on GumaKart's existing pre-filled checkout links (`createPrefilledChatCheckoutLink`, `/c/{code}`) and rails. Not ported: its call to a `POST /v1/checkout-links` GumaPay API that doesn't exist |
| GumaChat's QR Ph builder | **Adapted (36e).** As written it can't route money (no merchant account field). Rebuilt to start from the shop's own QR Ph code and add the amount and order number; its TLV and CRC helpers are reused |

---

## Architecture: built to stand alone later

```text
packages/gumapay/                 @gumakart/gumapay — pure engine, imports only zod
  src/statements/                 CSV/XLSX parsers, column mapping, provider presets
  src/normalize.ts                StatementLine → NormalizedTxn (centavos, UTC, cleaned reference)
  src/match.ts                    matchPayments(txns, expectedPayments, priorAllocations) → proposals
  src/cod.ts                      matchRemittance(lines, codExpectations) → results
  src/report.ts                   period summaries
  src/checkout/rails.ts           which payment rails to offer for an order (pure rules)
  src/checkout/qrph.ts            parse the shop's QR Ph code, add amount + order number, re-sign CRC
  src/ports.ts                    ExpectedPaymentSource, ReceivingAccountSource, ConnectorSource
  src/*.test.ts

packages/db/src/schema/gumapay.ts        tables in pgSchema("gumapay")
packages/db/src/queries/gumapay/*.ts     adapters: implement the ports from GumaKart tables, save results

apps/admin/lib/gumapay.ts                facade used by routes, cron and UI
apps/admin/app/api/gumapay/*             upload, review and confirm routes (seller session)
apps/admin/app/api/cron/gumapay          matching and COD-overdue job
```

Rules that keep it separable:

1. `packages/gumapay` never imports `@gumakart/*`, Next.js or a database client. It takes and returns
   plain typed data. Everything GumaKart-specific sits behind `ports.ts`.
2. All GumaPay tables live in the Postgres schema `gumapay`. They reference only `tenants.id`,
   `orders.id`, `users.id`, `payment_transactions.id` and `locations.id`, all listed in
   `schema/gumapay.ts`. Launching on its own means swapping those adapters for an API and dumping
   one schema.
3. Seller-facing routes call the facade, never the engine directly, so a later standalone API can
   reuse the same facade.
4. **Name in the UI:** surfaces say what happened ("Found in your GCash statement"), with a small
   "GumaPay" label on the reconciliation report only (decision D1). BRAND.md: don't describe it as
   working until 36b ships.

Run order inside GumaKart: an upload is parsed in the request (files ≤ 2 MB, ≤ 5,000 rows) and saved.
Matching runs in the cron (`/api/cron/gumapay`, every 5 minutes, cron lock like the others) and also
right after an import, so the seller sees results within seconds.

---

## Slice 36a — Statement import (M)

### What the seller sees

Settings → Payments gets a **Payment records** card:

- **Upload statement**: pick the receiving account (the shop's GCash, Maya or bank account from
  Payments settings), then a CSV or XLSX file.
- First upload from a new format: a column-mapping step (date, amount, credit/debit, reference,
  description, name). The mapping is saved per account and reused next time. Presets for known exports
  are added as real files are collected.
- After the import: "142 lines read · 38 incoming payments saved · 4 already imported · 2 skipped (why)".
- An import history list with file name, account, date range and counts. Delete an import (only if none
  of its lines are confirmed on an order).

### Rules

- **Only incoming credits are kept.** Outgoing lines are dropped while parsing, except those that look
  like a reversal of a kept credit (same reference, or a description that names a reversal or refund),
  which are kept as `out` lines. This keeps personal spending out of GumaKart (Data Privacy Act:
  data minimization).
- **Duplicates are ignored, idempotently:** same `(tenant, account, provider_reference)` or, when there
  is no reference, the same line hash (date, amount, description, running balance). A re-uploaded file
  (same SHA-256) is refused with "Already imported on Dec 12".
- **Amounts** are parsed to centavos. Ambiguous formats (`1.250`, `1,250`) use the account's preset or
  the mapping step's sample preview. A row that can't be parsed is skipped with a reason, never guessed.
- **Times** are read as Asia/Manila unless the file says otherwise, then stored in UTC.
- The uploaded file is kept in private storage for 30 days (for disputes), then deleted. Counterparty
  names on lines are cleared after 180 days, like Phase 35a.

### Data (migration `0058_gumapay`)

```sql
create schema if not exists gumapay;

create table gumapay.statement_imports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  account_key varchar(40) not null,          -- gcash | maya | bank:<n>, from settings_json.payments.receiving
  source varchar(12) not null,               -- csv | xlsx | connector
  file_key text,                             -- private storage key; null after 30 days
  file_sha256 char(64),
  column_map jsonb,
  period_start timestamptz,
  period_end timestamptz,
  rows_read int not null default 0,
  rows_saved int not null default 0,
  rows_duplicate int not null default 0,
  rows_skipped int not null default 0,
  skipped_reasons jsonb not null default '[]',
  status varchar(12) not null default 'done',  -- done | failed | deleted
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index statement_imports_file_uq on gumapay.statement_imports (tenant_id, file_sha256)
  where file_sha256 is not null and status <> 'deleted';

create table gumapay.transactions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  import_id uuid references gumapay.statement_imports(id) on delete cascade,
  account_key varchar(40) not null,
  direction varchar(3) not null check (direction in ('in','out')),
  amount numeric(12,2) not null check (amount > 0),
  currency char(3) not null default 'PHP',
  occurred_at timestamptz not null,
  provider_reference varchar(64),            -- normalised: letters and digits only
  memo text,                                 -- the buyer's message / description
  counterparty_name varchar(120),
  counterparty_last4 varchar(4),
  line_hash char(64) not null,
  status varchar(12) not null default 'unmatched',
    -- unmatched | proposed | partial | matched | ambiguous | ignored | reversed
  location_id uuid references locations(id) on delete set null,   -- POS counter QR, if known
  created_at timestamptz not null default now()
);
create unique index gp_txn_ref_uq on gumapay.transactions (tenant_id, account_key, provider_reference)
  where provider_reference is not null;
create unique index gp_txn_hash_uq on gumapay.transactions (tenant_id, account_key, line_hash);
create index gp_txn_open_idx on gumapay.transactions (tenant_id, status, occurred_at)
  where status in ('unmatched','proposed','partial','ambiguous');
```

### Acceptance (36a)

- [ ] The same file twice: the second upload is refused; an overlapping file saves only the new lines.
- [ ] Outgoing personal lines are never stored (test with a fixture containing salary and shopping lines).
- [ ] Unparseable rows are counted and listed, never saved with a guessed amount.
- [ ] Shop A can't read, list or delete shop B's imports or lines (tenant-scope test).
- [ ] Fixtures from real, anonymised exports for at least Maya Business and two banks.
      **Confirm what GCash offers sellers** (the personal app emails a PDF; GCash for Business may
      differ) before promising GCash in the UI.

---

### As built — 36a (2026-12-18, not committed, not migrated, not deployed)

| Piece | File |
|---|---|
| Engine package `@gumakart/gumapay` (imports only Node/Web APIs): CSV reader, centavo amounts, Manila dates, column-map guess and checks, normaliser, receiving accounts, ports; 37 unit tests | `packages/gumapay/src/**` |
| Tables in schema `gumapay`, migration `0058_gumapay_statements`, `MIGRATION_HEAD` bumped | `packages/db/src/schema/gumapay.ts`, `packages/db/drizzle/0058_gumapay_statements.sql` |
| Adapter: accounts, saved maps, known references, save in one transaction, list, delete, 180-day name sweep | `packages/db/src/queries/gumapay-statements.ts` |
| Tenant-scope guard now covers both GumaPay tables | `packages/db/src/tenant-scope.test.ts` |
| Integration test (local Postgres): duplicates, overlap, tenant scope, delete rules, retention | `packages/db/src/gumapay-statements.test.ts` (in `test:integration`) |
| Facade + routes `GET/POST /api/gumapay/statements`, `DELETE /api/gumapay/statements/:id`, permission `settings.payments` | `apps/admin/lib/gumapay.ts`, `apps/admin/app/api/gumapay/statements/**`, `packages/db/src/types/staff-permissions.ts` |
| **Payment records** card (upload, mapping step, history, delete) at the bottom of Settings → Payments | `apps/admin/components/settings/payment-records-card.tsx`, `payments-settings.tsx` |
| Name sweep runs with the hourly Phase 35a sweep | `apps/admin/lib/payment-checks.ts` |

**Differences from the spec above.**

- **CSV only.** No spreadsheet library is installed; an `.xlsx` upload gets "Save the file as CSV first".
  XLSX support needs a dependency decision (Workers-compatible parser) before it's added.
- **The uploaded file is not kept** (no `file_key`): only the incoming lines are stored, so there is no
  30-day file sweep. Better for privacy; a dispute uses the seller's own copy.
- **Duplicate rules tightened:** the provider-reference unique index includes `direction`, so a reversal
  can carry the reference of the payment it undoes. A reference counts as unique only when it looks like
  a transaction id (6+ characters, 4+ digits); words such as "INSTAPAY" stay in the memo.
- **Two identical lines in one file are both kept:** each line's hash includes its occurrence number
  among identical lines, so a re-upload still dedups but two real ₱500 payments in the same minute don't
  collapse into one.
- **A single unsigned amount column with no direction column is refused** ("we can't tell money in from
  money out"), so personal spending can never be stored as incoming.
- **Saved column maps** are the last import's map for the same account and identical headers (stored on
  the import); no settings change. No provider presets yet: they need real exports first.
- **One migration per slice.** 0058 has 36a's tables only; 36b, 36c and 36e add theirs in their own migrations.
- **No "GumaPay" name in the UI yet** (D1 open; BRAND.md says not before 36b ships).

**Migration 0058 checked 2026-12-18** on a temporary branch of Neon test project `cold-firefly-34357296`
(branch at 0057; deleted afterwards): applied in one transaction; same-file block, file freed after delete,
reference duplicate per direction (reversal with the same reference allowed), hash duplicate, zero-amount and
bad-status checks, and tenant-delete cascade all behaved as intended; all 8 indexes present.

**Not yet verified:** the integration test `gumapay-statements.test.ts` (needs local Postgres; Docker isn't
installed on the build machine), the card in a browser, and real GCash/Maya/bank exports.

## Slice 36b — E-wallet and bank payment matching (M–L)

### The reference that makes matching work

Matching is reliable only when the buyer's transfer carries the order number. So:

- The order page, the checkout success screen and the "how to pay" SMS all say: **"Ilagay po ang
  `SUN-0043` sa message ng GCash/Maya."** (one line, copy button).
- The Taglish closer sends a checkout link before the order exists, so it has no order number then. When
  a buyer in chat asks how to pay for an order that is already placed, the closer adds the same line.
- The reference is the existing order number. There is no new code to remember.

### Matching rules (deterministic, no AI, unit-tested in `packages/gumapay/src/match.ts`)

The amount due is `orders.total − gift_card_amount − already confirmed payments`. Only orders that are
`unpaid` or `pending_verification`, not cancelled, with a manual e-wallet or bank method, are candidates.

| Statement line | Result | Order card shows |
|---|---|---|
| Memo or reference contains this order's number **and** amount = due | `proposed` (ready to confirm) | ✅ "₱1,250.00 found in your GCash statement, Dec 18 2:14 PM, ref 1023…" |
| Order number found, amount < due | `partial`; the order stays where it is | ⚠ "₱800 of ₱1,250 received. ₱450 still due." |
| Several lines with the same order number add up to the amount due | All `proposed` together | ✅ "Paid in 2 transfers: ₱800 + ₱450" |
| Order number found, amount > due | `proposed` with a note | ⚠ "Received ₱1,300, order is ₱1,250 (₱50 over)" |
| No order number, but the line's reference = the reference the buyer typed or the Phase 35a check read from the screenshot | `proposed` | ✅ "Matches the buyer's screenshot reference" |
| Amount = due, no reference, exactly one candidate order in the 72 h before the line | `ambiguous` (review), one suggestion | "Possible match: ₱1,250 from Ana D. at 2:14 PM. Check it." |
| Amount matches more than one open order | `ambiguous`, all candidates listed | Shown in the review list, not on any card |
| Order number belongs to a cancelled or already paid order | `ambiguous` | Review list: "Paid to an order that's already paid/cancelled" |
| An `out` line reverses a line that was matched | Line `reversed`; if the order was confirmed paid, flag the order | ⚠ "This payment was reversed on Dec 20" (seller decides; no automatic state change) |
| A line already allocated to another order | Never re-used | — |

Order numbers are found case-insensitively, ignoring spaces and dashes (`sun0043`, `SUN 43` → `SUN-0043`)
but only for this shop's prefix. A memo naming two order numbers goes to review.

### What the seller sees

- **Order card / drawer:** the ✅ or ⚠ line above, next to the Phase 35a screenshot panel. Buttons stay
  **Confirm payment** / **Didn't receive it**. Confirm on a proposed match fills in the reference and
  links the statement line.
- **To confirm tab:** a group "Found in your statements (12)" with **Confirm all 12**. It opens one dialog
  listing each order, amount and line, with an untick option. Each order is confirmed through
  `applyOrderAction('confirm_payment', source 'seller')`, one at a time, each audited.
- **Payments to check** (under To confirm): ambiguous, partial, over, reversed and "paid to the wrong
  order" lines, with **Link to order…**, **Not an order payment** (sets `ignored`) and **Undo**.
- **Unmatched incoming payments** stay listed for 30 days, then drop off the list (they stay in reports).

### How it works

1. After an import, and every 5 minutes, `matchPayments()` runs per shop with open lines and open orders.
2. Proposals are written as `gumapay.payment_matches` rows in one database transaction that first locks
   the transaction line (`select … for update`), so two runs can never allocate the same money twice.
3. Seller confirm, in one transaction: the match becomes `confirmed`, the existing `confirm_payment`
   action runs, `payment_transactions.reference` and `verified_by/at` are set, the line becomes `matched`,
   and an audit line is written. Reject, undo and link all write audit lines too.
4. The deal pipeline (`syncDealsFromOrders`) moves the chat's deal as it does today, because the order
   changed through the normal action.

### Data (same migration)

```sql
create table gumapay.payment_matches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  transaction_id uuid not null references gumapay.transactions(id) on delete cascade,
  order_id uuid not null references orders(id) on delete cascade,
  allocated_amount numeric(12,2) not null check (allocated_amount > 0),
  rule varchar(24) not null,        -- order_ref_amount | order_ref_partial | proof_reference | amount_window | manual
  outcome varchar(12) not null default 'proposed',  -- proposed | confirmed | rejected | superseded | reversed
  payment_transaction_id uuid references payment_transactions(id) on delete set null,
  decided_by uuid references users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index gp_match_order_idx on gumapay.payment_matches (order_id);
create index gp_match_txn_idx on gumapay.payment_matches (transaction_id);
-- One live allocation per (line, order); the sum per line ≤ line amount is enforced under the row lock.
create unique index gp_match_live_uq on gumapay.payment_matches (transaction_id, order_id)
  where outcome in ('proposed','confirmed');
```

### Acceptance (36b)

- [ ] Every row of the rules table has a unit test with integer-centavo amounts.
- [ ] No GumaPay code path sets `paid`. A test fails if the cron or matcher calls `confirm_payment`.
- [ ] Two concurrent matcher runs on the same shop produce one allocation per line (race test).
- [ ] Partial then remainder: two lines, one order; proposed together only when the sum equals the amount due.
- [ ] A reversal after confirmation flags the order and changes nothing else.
- [ ] Bulk confirm of 20 orders: 20 audit lines, 20 `confirm_payment` actions, deals moved.
- [ ] A screenshot reference alone (no statement line) never produces a proposal.
- [ ] The order number in the payment instructions shows on the order page, checkout success, the SMS, and the closer's reply about a placed order.

### As built — 36b (2026-12-18, not committed, not migrated, not deployed)

| Piece | File |
|---|---|
| Matcher (pure): order-number finding, the rules table, partials, splits, over/extra payments, reversals, rejected pairs; 30 unit tests | `packages/gumapay/src/match/**` |
| Migration `0060_gumapay_matching`: `gumapay.payment_matches`; review reason, candidate orders, reversal link and matched time on lines; `MIGRATION_HEAD` bumped | `packages/db/drizzle/0060_gumapay_matching.sql`, `schema/gumapay.ts` |
| Adapter: runs the matcher per shop under a per-shop advisory lock, writes only the difference, one audit line per run that changed something | `packages/db/src/queries/gumapay-matching.ts` |
| Seller decisions: confirm (through `confirm_payment` as the seller, in one transaction), reject, link, not an order payment, undo; each audited | `packages/db/src/queries/gumapay-decisions.ts` |
| Read side: To confirm lists and the order card line | `packages/db/src/queries/gumapay-review.ts`, `statementMatch` on the seller order list (`queries/orders.ts`) |
| Boundary guard: matcher, cron, review and engine never call an order action or write orders, payment rows or wallets; decisions use only `confirm_payment` / source seller | `packages/db/src/gumapay-boundary.test.ts` (unit tests) |
| Integration test (local Postgres): no auto-confirm, idempotent re-run, 3-way race, confirm path, reversal after confirm, reject/undo, partial then remainder, bulk 20, tenant scope | `packages/db/src/gumapay-matching.test.ts` (in `test:integration`) |
| Routes `GET /api/gumapay/matches`, `POST /api/gumapay/matches/confirm`, `PATCH /api/gumapay/matches/lines/:id`, permission `orders.payments` | `apps/admin/app/api/gumapay/matches/**`, `staff-permissions.ts` |
| Cron `/api/cron/gumapay`, every 5 minutes at :x4/:x9 (beside tracking); matching also runs right after an import and when the To confirm tab opens | `apps/admin/app/api/cron/gumapay/route.ts`, `lib/cron-schedule.ts`, `lib/gumapay.ts` |
| UI: ✅/⚠ line on the order card; on To confirm, "Found in your statements (N)" with **Confirm all** (dialog with untick), "Payments to check" (link, not an order payment, undo, confirm a part payment anyway), unmatched list (30 days), reversed-after-paid alert; import result says how many to check | `apps/admin/components/gumapay/*`, `orders-manager.tsx`, `payment-records-card.tsx` |

**⚠ Changes to built behaviour (flagged):**

- **Confirm payment** on an order with a statement proposal now confirms through GumaPay: same `confirm_payment`
  action and result, plus the statement reference is saved on the payment row and the line is linked. Falls back
  to the old path if the proposal disappeared between the check and the tap. (`api/orders/[orderId]/confirm-payment`)
- **Payment not received** also rejects that order's statement proposals, so the pair goes to Payments to check
  and is never proposed again. (`api/orders/[orderId]` reject_payment)
- **Confirm payment becomes the main button** on an unpaid order (To pay) when its money was found in a statement.
  Before, it was secondary unless the buyer had sent a screenshot.
- **36a delete rule relaxed:** an import can be deleted unless one of its lines is confirmed on an order (or was
  reversed after); open proposals are deleted with the lines. Before, any matched-looking status blocked it.

**Differences from the spec above.**

- **One live match per line** (unique on `transaction_id`), stricter than one per (line, order): the same money can
  never sit on two orders. One transfer that pays two orders is linked to one and the other confirmed by hand.
- **Rules added:** a buyer who paid twice (the first payment covers the order) gets the first proposed and the second
  in review as an extra payment; several transfers over the total that don't split cleanly go to review.
- **Amount-only window:** orders placed up to 72 h before the payment, or up to 15 minutes after (clock skew).
  Only orders paid by GCash / Maya / bank and on the same kind of account are suggested; never proposed.
- **Named orders in other states:** a line naming a COD order still due, or a failed one, is treated as open
  (Confirm payment accepts both).
- **Part payments** show in Payments to check with "Confirm as paid anyway"; the order stays where it is.
- **Reversed after paid:** shown as an alert on To confirm and on the order card. No push or SMS to the seller yet.
- **Order number in payment instructions:** already on the buyer's order page (36e). Checkout success, the "how to
  pay" SMS and the closer's reply are **not changed or checked** in this slice.

**Not yet verified:** migration 0060 on a Neon branch, the integration test (needs local Postgres), the screens in a
browser, and real statement exports.

---

## Slice 36c — COD remittance reconciliation (M)

### The problem

A delivered COD order is marked `paid` today. The cash is with the courier until it is remitted, minus
shipping and COD fees. Nobody checks that the remittance covers every parcel.

### What the seller sees

- Settings → Payments → Payment records: **Upload courier remittance** (choose the courier, then the
  CSV/XLSX), with the same mapping step as 36a (waybill or tracking number, COD amount, fees, net,
  remittance date).
- **Reports → COD remittance**:
  - "Expected from couriers: ₱18,450 (23 parcels)". This is a receivable, not a balance that GumaPay holds.
  - "Remitted: ₱16,980 · Fees deducted: ₱1,020 · Short: ₱450 on 1 parcel · Overdue: 2 parcels".
  - One row per parcel: order, courier, delivered date, COD amount, remitted, fees, status.
- The order card of a delivered COD order shows "COD remitted Dec 20 (₱890 − ₱45 fees)" or ⚠ "Courier
  hasn't remitted yet (delivered 9 days ago)".
- One in-app notification a week when there are overdue or short parcels. No SMS.

### Rules (deterministic, `packages/gumapay/src/cod.ts`)

| Fact | Status |
|---|---|
| COD order delivered, no remittance line yet, within the courier's window (default 7 days, per courier setting) | `expected` |
| Remittance line with the order's waybill/tracking number, collected amount = COD amount | `remitted` (fees shown separately, never counted as short) |
| Collected amount < COD amount | `short` (shows the difference) |
| Past the window with no line | `overdue` |
| Line whose waybill matches no order | `unknown` (review list) |
| Same waybill in two remittance files | Second one ignored as a duplicate |
| Order `failed_delivery` or `returned` | `not_due`; a remittance line for it goes to review |

Own riders and walk-in COD: the seller can tick **Cash received** on the order card, which sets `remitted`
with `source = seller` and an audit line.

**The order's payment state is not changed by any of this.** Delivered COD stays `paid` as today
(decision D3 asks whether that should wait for remittance).

### Data (same migration)

```sql
create table gumapay.cod_remittances (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  import_id uuid references gumapay.statement_imports(id) on delete cascade,
  courier varchar(24) not null,               -- bayango | jnt | flash | lbc | ninjavan | other
  remitted_at timestamptz,
  gross_amount numeric(12,2) not null default 0,
  fees_amount numeric(12,2) not null default 0,
  net_amount numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);

create table gumapay.cod_expectations (
  order_id uuid primary key references orders(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  courier varchar(24),
  waybill varchar(64),
  expected_amount numeric(12,2) not null,
  delivered_at timestamptz not null,
  due_by timestamptz not null,
  status varchar(10) not null default 'expected',   -- expected | remitted | short | overdue | not_due
  remitted_amount numeric(12,2),
  fees_amount numeric(12,2),
  remittance_id uuid references gumapay.cod_remittances(id) on delete set null,
  source varchar(8),                                -- file | seller | connector
  updated_at timestamptz not null default now()
);
create index gp_cod_open_idx on gumapay.cod_expectations (tenant_id, status, due_by)
  where status in ('expected','short','overdue');
create unique index gp_cod_waybill_uq on gumapay.cod_expectations (tenant_id, courier, waybill)
  where waybill is not null;
```

`cod_expectations` rows are created by the cron when a COD order reaches `delivered` (and closed as
`not_due` on `failed_delivery`/`returned`), so no trigger is added to `orders`.

BayanGo: when the partner API gains a settlement endpoint or webhook, it feeds the same matcher through
`ConnectorSource` (`source = connector`). Until then BayanGo remittances are uploaded like any courier.

### Acceptance (36c)

- [ ] Each rules-table row has a unit test; fees never count as short.
- [ ] Re-uploading a remittance file changes nothing.
- [ ] A delivered COD order without remittance becomes `overdue` exactly once, after the window.
- [ ] No change to order payment state from any 36c code path (regression test on BayanGo `delivered`).
- [ ] Shops without COD see no COD section.

### As built — 36c (2026-12-18, not committed, not migrated, not deployed)

| Piece | File |
|---|---|
| Rules table, remittance reader, column-map suggestion (pure) | `packages/gumapay/src/cod.ts`, `cod.test.ts` (26 tests) |
| Migration | `packages/db/drizzle/0061_gumapay_cod.sql`: `statement_imports.kind`, `cod_remittance_lines`, `cod_expectations` |
| Expectations, matching, overdue, upload, delete, Cash received, report, weekly alert list | `packages/db/src/queries/gumapay-cod.ts` |
| Integration test (local Postgres) | `packages/db/src/gumapay-cod.test.ts` |
| Upload facade | `apps/admin/lib/gumapay.ts` (`importCodRemittance`) |
| Routes | `api/gumapay/cod` (report, `reports.view`), `cod/remittances` (+ `[importId]`, `settings.payments`), `cod/orders/[orderId]` and `cod/lines/[lineId]` (`orders.payments`), `api/cron/gumapay-cod-alerts` |
| Cron | COD reconciliation runs inside `/api/cron/gumapay` (every 5 min); the alert job runs Monday 01:10 UTC (09:10 Manila) |
| Screens | `components/settings/cod-remittance-card.tsx` (Settings → Payments), `components/gumapay/cod-remittance-report.tsx` (Reports), `components/gumapay/cod-remittance-line.tsx` (order card) |

**⚠ Changes to built behaviour (flagged):**

- **36a statement list and delete** now look only at statement uploads (`kind = statement`). Remittance reports use the same import table but have their own list and delete.
- **`/api/cron/gumapay` response** is now `{ ok, matching, cod }` instead of the matcher's fields at the top level.
- **Reports page** gets a COD remittance card, and **Settings → Payments** gets a Courier COD remittances card. Both are hidden until the shop has had a COD order.
- **Delivered COD order cards** get a remittance line, with a "Cash received" button while the courier hasn't remitted.

No change to any order, payment row or wallet: a guard test (`gumapay-boundary.test.ts`) fails if `gumapay-cod.ts`, the COD routes or the cron sets an order's state or calls an order action.

**Differences from the spec above:**

- **Data shape.** The spec's `cod_remittances` (one row per remittance) became one row per parcel line (`cod_remittance_lines`), with the file recorded in `statement_imports` (`kind = cod_remittance`, `account_key` = courier). Per-line rows are needed for the "unknown" review list and for catching duplicates across files.
- **Waybill index.** `cod_expectations` has a plain index on waybill, not the spec's unique one, so two orders that share a mistyped waybill can't break the job.
- **Matching.** A line matches a parcel by waybill, or by a single order number in the report's reference column when the order has no waybill (BayanGo and own riders). Two lines for one parcel: the older counts, the other goes to review.
- **Lookback.** Only COD orders delivered in the last 30 days when 36c first sees them get an expectation, so existing shops aren't shown months of old parcels as overdue.
- **What's left out.** Pickup, POS and marketplace orders get no expectation, because that cash isn't with a courier. On a pickup order, "Cash received" creates one.
- **Expected amount.** The COD amount is `total − gift card amount` (what the buyer hands over).
- **Over-remitted.** Collected more than the order counts as remitted, and the card shows the extra.
- **Per-courier window.** The window is 7 days for every courier (`COD_WINDOW_DAYS` in the engine). There's no settings screen for it yet.
- **Review list.** A line can be hidden with "Sorted, hide it". It can't yet be linked to an order by hand.
- **Weekly alert.** It's a push notification through `notifySeller`. Two runs in one week replace the alert, because they share a tag, instead of sending a second one.

**Checked:** engine 99/99 (26 new), db unit 213/213, admin cron schedule 8/8, tsc clean for gumapay, db, admin and web.
**Migration 0061 checked 2026-12-18** on a temporary branch of Neon test project `cold-firefly-34357296` (0058–0061 applied in one transaction, 29 statements; branch deleted afterwards): import `kind` defaults to `statement` and refuses others; one line per courier and waybill (same waybill under another courier allowed); zero collected, negative fee, bad status and bad source refused; one expectation per order; deleting an import deletes its lines, keeps the expectation and clears its line link. The job's three raw SQL queries run on the real schema (no delivered COD orders in the test data, so 0 rows).
**Not yet verified:** the integration test (needs local Postgres), the screens in a browser, real courier remittance exports.

---

## Slice 36d — Reconciliation report, branches and events (S–M)

- **Reports → Payment reconciliation** (labelled "GumaPay"), for a chosen period and account:
  orders expected; confirmed by statement; confirmed by hand (no statement line); partial; unmatched
  incoming lines; reversed; COD expected, remitted, short and overdue. Download as CSV.
- **By branch and cashier:** POS sales paid by e-wallet at a counter are matched like online orders
  when the line can be tied to a `location` (a per-location receiving account or QR). The report then
  splits by `locations` and `register_sessions`. Cash drawer counting stays in the POS as today.
- `gumapay.reconciliation_runs` stores each generated report's totals (period, account, location,
  totals JSON, created_by) so a past report can be shown again unchanged after later corrections.
- **Webhook events** (Phase 15 machinery, no new delivery code): `payment.matched`, `payment.mismatched`,
  `payment.review_needed`, `payment.reversed`, `cod.remittance_short`, `cod.remittance_overdue`,
  `reconciliation.completed`. Added to the event list and the Developers docs tab.

### Acceptance (36d)

- [ ] Report totals equal the sum of their rows (property test on random fixtures).
- [ ] A saved run shows the same numbers after a later match is undone.
- [ ] Events are delivered through the existing signed, retried pipeline; matching never waits on delivery.

### As built — 36d (2026-12-18, not committed, not migrated, not deployed)

| Piece | File |
|---|---|
| Report rules: order, line and COD categories, totals, by branch and by cashier, CSV (pure) | `packages/gumapay/src/report.ts`, `report.test.ts` (8 tests, including a 500-shop property test: every total equals the sum of its rows, and the branch split adds up) |
| Migration | `packages/db/drizzle/0062_gumapay_reconciliation.sql`: `gumapay.reconciliation_runs` |
| Report, saved runs, branch list | `packages/db/src/queries/gumapay-reconciliation.ts` |
| Webhook events | `packages/db/src/queries/gumapay-events.ts`; written by the matcher (`gumapay-matching.ts`), COD reconciliation (`gumapay-cod.ts`) and saving a report |
| Integration test (local Postgres) | `packages/db/src/gumapay-reconciliation.test.ts` |
| Routes (`reports.view`) | `api/gumapay/reconciliation` (report, `?format=csv`), `reconciliation/runs` (list, save), `reconciliation/runs/[runId]` (saved copy, `?format=csv`) |
| Screen | `components/gumapay/payment-reconciliation-report.tsx` on Reports, below COD remittance |

**What the report counts.**

- **Orders:** e-wallet and bank orders created in the period, from checkout, chat links or a POS counter. Cancelled, voided and marketplace orders are left out. Each order lands in one group:
  - Confirmed from a statement
  - Confirmed by hand (no statement line)
  - Paid through PayMongo
  - Found, waiting for you to confirm
  - Part paid
  - Not paid yet
  - Payment reversed
- **Statement lines:** incoming lines only, grouped by their 36b status.
- **COD:** parcels delivered in the period, grouped by their 36c status, plus amounts remitted, fees and short.

**⚠ Changes to built behaviour (flagged):**

- **Phase 15 webhook fan-out** (`queries/developer.ts`): an event whose object isn't an order, variant, customer or product now sends the object saved with the event. Only GumaPay events have one. Order, product, variant and customer payloads are unchanged.
- **Developers → Webhooks** and the API reference list 7 new events. No existing endpoint receives them until the shop ticks them, because the event list can't store a wildcard.
- **36b matcher and 36c COD reconciliation** now also write `webhook_events` rows in their own transaction. They do this only when one of the shop's active endpoints subscribes to that event, so nothing changes for shops without webhooks.
- **Reports page** gets a Payment reconciliation card. It's hidden for shops with no e-wallet, bank or COD orders.

**Differences from the spec above:**

- **Branch and cashier matching isn't built.** The report splits orders by branch and by cashier. A POS e-wallet sale is already paid at the counter, so it counts as "confirmed by hand".
  - Matching those sales to statement lines needs a receiving account or QR per branch, which GumaKart doesn't have.
  - It also needs the matcher to check orders that are already paid; today it only proposes for unpaid ones. That changes 36b, so it needs Sam's sign-off.
- **Cashier, not shift.** The cashier split uses the POS staff member (`pos_staff`), not each register shift.
- **Filters.** Picking an account leaves COD out, since COD isn't an account. Picking a branch leaves statement lines out, since lines belong to an account. The report says so when it leaves a section out.
- **Saved copy.** A saved run keeps the whole report, rows included, so it reads back exactly as it was.
  - A report holds up to 5,000 rows per section. A longer period is refused with "pick a shorter period".
  - Saved runs can't be deleted yet.
- **Event rules:**
  - `payment.matched` and `payment.mismatched` are sent when the matcher makes a new proposal. A link the seller makes by hand sends nothing.
  - `payment.review_needed` is sent when a line first needs review.
  - `payment.reversed` is sent once per outgoing line that reverses a payment.
  - `cod.remittance_overdue` is sent once per parcel. `cod.remittance_short` is sent when a parcel turns short.
  - Payloads carry amounts, references and order numbers. They carry no sender names and no statement memos.

**Checked:** engine 107/107 (8 new), db unit tests 213/213 (boundary, tenant-scope, migration journal and staff permissions included), tsc clean for gumapay, db, admin and web.
**Migration 0062 checked 2026-12-18** on temporary branch `br-damp-rain-bin08b9x` of Neon test project `cold-firefly-34357296`. Main was at 0057, so 0058–0062 were applied in one transaction, 31 statements, all OK. All test rows were rolled back.

- Refused: an empty or backwards period, a negative row count, missing totals and an unknown branch.
- The GumaPay event and entity type fit `webhook_events`.
- The links are a cascade from tenant, `SET NULL` from branch and `SET NULL` from user.
- The `gumapay` schema has 25 indexes.
- The report's order query, run as plain SQL with its branch, cashier, match and PayMongo lookups, works on the 4 test GCash orders.
- A branch with stock history can't be deleted at all, because `stock_movements` refuses changes; that rule existed before 0062.

**Not yet verified:** the integration tests (need local Postgres), the screen in a browser, delivery to a real webhook endpoint.

---

## Slice 36e — Auto checkout (M)

GumaKart already sends pre-filled checkout links from the chat. 36e makes that checkout the GumaPay
front door: every checkout offers the rails that suit the shop and the order, carries the order number
as the payment reference, and feeds what happens next back into the chat.

### What the buyer sees

- In the chat, when they're ready: one message with the order summary and the checkout link (as today).
- On the checkout page, the ways to pay the shop has turned on, in this order:
  1. **PayMongo** (GCash, Maya, QR Ph, card): pays on PayMongo's page and comes back to "Paid ✅".
  2. **Scan to pay (QR Ph):** a QR made from the shop's own QR Ph code with **the exact amount and order
     number already filled in**. The buyer scans it with any bank or e-wallet app; the money goes straight
     to the shop's account.
  3. **Send to the shop's GCash/Maya/bank:** the account details, the amount and "Ilagay po ang
     `SUN-0043` sa message", each with a copy button, plus the existing screenshot upload.
  4. **COD**, with the existing COD confirmation.
- After paying directly: "We're checking your payment" on the order page. When the seller confirms, the
  buyer gets "Paid ✅, packing na po" in the chat.
- If a payment comes in short (from 36b): the chat gets "₱800 received po, ₱450 pa po ang kulang" with the
  same QR/link for the remainder.

### Rail rules (pure, `packages/gumapay/src/checkout/rails.ts`)

| Fact | Effect |
|---|---|
| Shop has PayMongo on (payments mode `paymongo` or `both`) | Offer PayMongo |
| Shop uploaded a valid QR Ph code for an account | Offer "Scan to pay" for that account |
| Shop has direct receiving accounts | Offer "Send to GCash/Maya/bank" |
| COD on, order within the COD limit, COD risk allows (Phase 35b) | Offer COD |
| Order total over the e-wallet single-transfer limit set in shop settings | Hide direct e-wallet, keep bank, QR Ph and PayMongo |
| No rail left | The link is refused; the closer hands over to the seller (as with the stock guard) |

### Per-order QR Ph (`packages/gumapay/src/checkout/qrph.ts`)

- The seller uploads or scans the QR Ph code from their GCash, Maya or bank app once
  (Settings → Payments → Scan to pay). GumaPay decodes it, checks the CRC, and keeps the merchant
  account fields exactly as issued. It never builds a merchant account field itself.
- For each order: set the point of initiation to dynamic (`01` = `12`), set the amount (`54`), put the
  order number in the reference (`62` subfield `05`), and recompute the CRC. The QR on the checkout page
  and in the chat is drawn from this string.
- **Verify before shipping** with real codes and apps (GCash, Maya, BPI, BDO, UnionBank, GoTyme): that the
  app accepts the prefilled amount, and whether the order number shows on the shop's statement line.
  If an issuer refuses an edited code, that account falls back to "Send to GCash/Maya/bank" with the
  reference line. Personal (P2P) codes may behave differently from merchant (P2M) codes; test both.
- If the reference reaches the statement, 36b matches those payments by order number without the buyer
  typing anything. That makes this the most automatic direct rail.

### Loop back to the chat (uses GumaChat's existing sending and drafts-by-default rules)

| Event | Chat message (sent per the shop's closer setting: auto or draft) |
|---|---|
| PayMongo paid (webhook) | "Paid ✅, salamat po! Packing na." |
| Direct payment confirmed by the seller (36b) | Same message |
| Partial payment found (36b) | "₱X received, ₱Y pa po" + link for the remainder |
| Link unpaid after the shop's window | The existing cart recovery nudge, now with the QR for the same amount |
| Payment reversed (36b) | **No buyer message.** Seller alert only |

### Data (same migration)

```sql
create table gumapay.qrph_sources (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  account_key varchar(40) not null,          -- matches settings_json.payments.receiving
  payload text not null,                     -- the shop's QR string as issued, CRC-checked
  merchant_name varchar(25),
  kind varchar(4) not null,                  -- p2m | p2p
  verified_at timestamptz,                   -- set once a test payment with an edited code arrived
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index gp_qrph_active_uq on gumapay.qrph_sources (tenant_id, account_key) where is_active;
```

Order checkout links already exist; 36e adds `rail` (`paymongo | qrph | direct | cod`) to the
`payment_transactions` row the buyer picks, so 36b and 36d know how each order was meant to be paid.

### Acceptance (36e)

- [ ] Each rail-rules row has a unit test; a link with no rail is refused with a handoff, never sent empty.
- [ ] QR Ph: parse → edit → CRC round-trip tests on real issued codes; the merchant account fields are
      byte-identical after editing; a bad CRC on upload is rejected.
- [ ] A real ₱1 test payment through an edited QR for each issuer reaches the shop's account (recorded in
      the spec before "Scan to pay" is shown for that issuer).
- [ ] PayMongo flow unchanged (regression on webhook → paid → chat message).
- [ ] Partial-payment chat message is sent once per partial line (replay test) and never mentions a reversal.
- [ ] No GumaPay code path writes to `tenant_wallets`, `tenant_payouts` or `wallet_ledger_entries`.

### What already existed (found while building, 2026-12-18)

Much of 36e was already in GumaKart, so it isn't rebuilt:

- **Rails and their rules:** checkout offers GCash, Maya, bank, QR Ph, card and COD; each e-wallet is
  either direct transfer or PayMongo (`paymentAdapters`, `isPaymentMethodEnabled` in
  `packages/db/src/types/tenant-checkout.ts`; QR Ph and card hidden in `manual_ewallet` mode). The
  planned `checkout/rails.ts` would have duplicated this and was **not written**.
- **The order number as reference:** the direct-transfer panel already asks for it in the transfer notes.
- **"Paid" message to the buyer:** `Order.PaymentConfirmed.V1` already sends the `payment_confirmed` SMS
  and email, for PayMongo and for seller-confirmed payments (`apps/admin/lib/automations.ts`).
- **How each order was meant to be paid:** `orders.payment_method` plus `payment_transactions.gateway` and
  `method_type` already say it, so the planned `rail` column was **not added**.

### As built — 36e part 1: Scan to pay (2026-12-18, not committed, not migrated, not deployed)

| Piece | File |
|---|---|
| QR Ph reader/editor: TLV parse, CRC-16/CCITT-FALSE, PH/PHP checks, P2P/P2M detection, per-order edit (01→12, 54 amount, 62/05 order number) keeping merchant account fields byte-identical; 6 tests | `packages/gumapay/src/checkout/qrph.ts` (+ `.test.ts`) |
| Table `gumapay.qrph_sources`, migration `0059_gumapay_qrph`, `MIGRATION_HEAD` bumped, tenant guard extended | `packages/db/src/schema/gumapay.ts`, `packages/db/drizzle/0059_gumapay_qrph.sql` |
| Save (replaces the account's code, starts untested), verify, remove, per-order payload, ₱1 test payload; audit lines | `packages/db/src/queries/gumapay-qrph.ts` |
| Integration test (local Postgres) | `packages/db/src/gumapay-qrph.test.ts` |
| Routes `GET/POST /api/gumapay/qrph`, `PATCH /api/gumapay/qrph/:id` (`settings.payments`) | `apps/admin/app/api/gumapay/qrph/**` |
| **Scan to pay** card: upload the app's QR screenshot (read in the browser), pay a ₱1.00 test from another account, tick "amount was filled in" and "money arrived", then **Turn on for buyers** | `apps/admin/components/settings/scan-to-pay-card.tsx`, `payments-settings.tsx` |
| Buyer order page: QR with amount and order number above the account details, plus **Save QR** (a buyer can't scan their own screen; GCash/Maya can read a saved QR from the gallery) | `apps/web/components/manual-payment-panel.tsx`, `apps/web/app/[tenantSlug]/orders/[orderNumber]/page.tsx` |
| `qrcode` (already used by admin, same version) and `@gumakart/gumapay` added to `apps/web` | `apps/web/package.json`, `next.config` |

**Migration 0059 checked 2026-12-18** on a temporary branch of Neon test project `cold-firefly-34357296`
(branch at 0057; 0058 then 0059 applied in one transaction, as a deploy would; branch deleted afterwards):
one live code per shop and account (a second is refused), replace keeps the old row as history, accounts
and shops are independent, unknown `kind` refused, new codes start active and untested, shop delete
cascades to its own codes only; all 10 GumaPay indexes present.

**Differences and limits.**

- **The ₱1 test is per code, done by the seller**, not by us per issuer. A replaced code starts untested
  again. Until it's turned on, buyers see exactly what they see today.
- **Reading the QR image** uses the browser's built-in reader when there is one (Chrome on Android and
  Mac) and the jsQR library otherwise. Added 2026-12-19 at Sam's request after a screen check: Chrome on
  Windows has no built-in reader either, so uploads failed there (`apps/admin/lib/qr-image.ts`).
- P2P/P2M detection uses the GUIDs `com.p2pqrpay` / `ph.ppmi.p2m`; it's informational only. Confirm with
  real codes.
- Whether the order number reaches the shop's statement line is still unknown per issuer; 36b matches on
  it only if it does.

### 36e part 2 — not built, needs sign-off (changes built behaviour)

| Item | What it changes |
|---|---|
| "Paid ✅" also in the **chat thread** (Messenger/IG) when the order came from a chat, within the 24 h window | Buyers who already get the SMS/email would also get a chat message |
| Cart recovery nudge carries the Scan-to-pay QR | Changes the existing nudge message |
| Partial-payment chat message ("₱450 pa po") | Needs 36b first |
| Show "Scan to pay" as its own choice on the checkout page | Changes the checkout method list; part 1 instead shows the QR after the buyer picks GCash/Maya/bank |

**Sam's decision, 2026-12-18:** build only **"Paid ✅" in the chat**. The other three stay unbuilt:

- **Nudge QR.** The unpaid-order nudge already links to the order page, which has shown the QR since part 1.
- **Part-payment message.** A statement match is only a proposal, so the message could tell the buyer a wrong amount (decision B).
- **Scan to pay as its own choice.** It would change the checkout list.

### As built — 36e part 2: "Paid ✅" in the chat (2026-12-18, not committed, not deployed, no migration)

| Piece | File |
|---|---|
| Message text (pure; 3 tests) | `apps/admin/lib/paid-chat-notice.ts` (+ `.test.ts`): "Paid ✅, salamat po Maria! Natanggap na namin ang bayad para sa order SUN-0043. Packing na po, sasabihan ka namin pag naipadala na." A pickup order says "ready na for pickup". |
| Which chat, and was it already sent | `packages/db/src/queries/social-automation.ts` (`getPaidChatTarget`, read-only) |
| Sending | `apps/admin/lib/social-automation.ts` (`sendPaidChatNotice`) |
| Trigger | `apps/admin/lib/automations.ts`: on `Order.PaymentConfirmed.V1` (PayMongo or the seller's Confirm payment), after the existing SMS/email |
| Integration test (local Postgres, mock send) | `apps/admin/lib/social-automation.integration.test.ts`: sent once, a retry is `already_sent`, a non-chat order and another shop send nothing, a paused chat sends nothing |

**⚠ Change to built behaviour:** a buyer whose order came from a Messenger or Instagram chat now gets this chat message as well as the "payment confirmed" SMS/email. The SMS and email are unchanged.

**When it's sent:**
- **Only if all of these are true:**
  - the order was paid through PayMongo or confirmed by the seller;
  - the order's checkout link was sent in a chat (`orders.social_thread_id`);
  - the shop's AI closer is on;
  - the chat isn't paused for the seller;
  - the buyer messaged within Meta's 24-hour window.
- **Once per order:** checked in the chat log under a per-order lock, so an outbox retry doesn't send it twice.
- **Never for COD or cancelled orders**, the same rule as the SMS.
- **A failed send is logged and never retried.** The SMS and email are the main confirmation.
- **It never mentions a reversal or an amount still owed.**

**Checked:** admin unit tests 32/32 (3 new), db unit tests 213/213, tsc clean for db and admin.
**Not yet verified:** the integration test (needs local Postgres), a real Messenger/Instagram send.

---

## Tests

- `packages/gumapay/src/checkout/*.test.ts`: QR Ph parse/edit/CRC (synthetic codes now; real issued codes before an issuer is promised).
- `packages/gumapay/src/statements/*.test.ts`: parsers, mapping, amounts, Manila time, duplicates, outgoing-line dropping.
- `packages/gumapay/src/match.test.ts`: the 36b rules table row by row, partials, overpay, reversal, order-number normalising.
- `packages/gumapay/src/cod.test.ts`: the 36c rules table, fees, duplicates, windows.
- `packages/db/src/gumapay.test.ts`: tenant scoping on every table, the allocation race, confirm goes through `confirm_payment`, audit lines written.
- e2e smoke: upload a statement fixture → ✅ on the order card → Confirm all → orders paid, deals moved.

## Open decisions for Sam

| # | Decision | Recommendation |
|---|---|---|
| D1 | Show the name "GumaPay" to sellers? | Only on the reconciliation report and the Payment records card. Everywhere else say what happened. |
| D2 | Add a few centavos to a manual e-wallet order's total (₱1,250.07) so amount-only matches become unique? | No for now. It changes the price the buyer sees. Rely on the order number in the message; revisit if too many lines come in without it. |
| D3 | Should a delivered COD order wait for remittance before it counts as `paid`? | No in this phase. Keep `delivered ⇒ paid` and show remittance status beside it; changing it touches revenue reports, deals and LTV. |
| D4 | Auto-confirm when a statement line matches exactly (decision B revisited)? | Not in this phase. After 36b has run for a month, compare proposals against seller decisions; if sellers confirm nearly all of them, offer an opt-in per shop. |
| D5 | Plan caps | No cap on imports (no AI cost). Free plan: 2 statement uploads a month; paid plans unlimited. |
| D6 ✅ **Decided 2026-12-18: as recommended.** | PayMongo today collects on GumaKart's platform account and pays out to shops. That is the one place in Guma OS where the platform holds seller money. Keep it, or move each shop to its own PayMongo account so the money goes straight to them? | Offer "connect your own PayMongo" as the default for new shops (money never passes through GumaKart, and the GumaPay boundary holds on every rail). Keep the platform account only after the legal/BSP review in the PayMongo track says it's allowed. Either way, GumaPay's checkout and matching work the same. |
| D7 | Which rail shows first on the checkout page? | PayMongo when on (instant confirmation), then Scan to pay, then direct transfer, then COD. |

## Not in this phase

- Live provider connections (Maya, GCash, GoTyme, banks, QR Ph acquirers). Only with authorized API
  access, official documentation and a Philippine regulatory counsel review of the read-only data access.
  Never assume an endpoint, format or permission exists.
- PDF statements and forwarding statement emails to an inbox (next, once CSV is proven).
- Building QR Ph merchant account fields from scratch. 36e only edits the amount and reference of a code
  the shop's own bank or e-wallet issued.
- GumaPay holding, pooling, settling or paying out money, or paying on a buyer's behalf. (GumaKart's
  existing PayMongo payouts are covered by D6, not by GumaPay.)
- Automatic confirmation of any payment (decision B).
- A standalone GumaPay app. The architecture above keeps that possible; launching it is a separate
  product decision.

## Privacy notes (Data Privacy Act)

- Purpose: confirming the shop's own orders. Data minimization: only incoming lines and reversals are kept.
- Retention: uploaded files 30 days; counterparty names 180 days; amounts, references and match history
  kept as order records.
- Access: uploading statements and remittances needs `settings.payments` (owner only); reviewing and
  confirming matches needs `orders.payments` (owner and manager), the same as Confirm payment today.
- A buyer's data-subject request covers their lines through the order link (export, and delete names).
- No claim of regulatory approval or certification in UI or marketing.

## Build order

36e (rails and QR Ph) and 36a can start together: they share only the migration. Then 36b (which also
turns on 36e's partial-payment chat message), 36c, 36d, each with a review gate. 36c can start right after
36a, because it shares only the import code. Collect real QR Ph codes and statement exports first; both
slices depend on them.
