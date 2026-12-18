-- Phase 36b: GumaPay payment matching (docs/PHASE-36-GUMAPAY-SPEC.md). Additive only.
--
-- Statement lines (36a) are matched to orders. A match is a proposal: only the seller's Confirm
-- payment marks an order paid, through the existing confirm_payment action. These tables never
-- change an order, a payment row or a wallet by themselves.

-- Why a line needs the seller's eye, and which orders it could be for.
ALTER TABLE "gumapay"."transactions" ADD COLUMN IF NOT EXISTS "review_reason" varchar(24);--> statement-breakpoint
ALTER TABLE "gumapay"."transactions" ADD COLUMN IF NOT EXISTS "review_order_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- An outgoing line that reverses an incoming one.
ALTER TABLE "gumapay"."transactions" ADD COLUMN IF NOT EXISTS "reverses_transaction_id" uuid REFERENCES "gumapay"."transactions"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "gumapay"."transactions" ADD COLUMN IF NOT EXISTS "matched_at" timestamp with time zone;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "gumapay"."payment_matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"transaction_id" uuid NOT NULL REFERENCES "gumapay"."transactions"("id") ON DELETE CASCADE,
	"order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE CASCADE,
	"allocated_amount" numeric(12, 2) NOT NULL CHECK ("allocated_amount" > 0),
	"rule" varchar(24) NOT NULL CHECK ("rule" IN ('order_ref_amount', 'order_ref_split', 'order_ref_partial', 'order_ref_over', 'proof_reference', 'manual')),
	-- proposed → confirmed (seller) | rejected (seller) | superseded (a later run changed its mind) | reversed (money went back)
	"outcome" varchar(12) DEFAULT 'proposed' NOT NULL CHECK ("outcome" IN ('proposed', 'confirmed', 'rejected', 'superseded', 'reversed')),
	-- The order's payment row, set when the seller confirms.
	"payment_transaction_id" uuid REFERENCES "payment_transactions"("id") ON DELETE SET NULL,
	"decided_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_matches_order_idx" ON "gumapay"."payment_matches" ("order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_matches_txn_idx" ON "gumapay"."payment_matches" ("transaction_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_matches_tenant_idx" ON "gumapay"."payment_matches" ("tenant_id", "outcome");--> statement-breakpoint
-- One live allocation per line: the same money can never sit on two orders at once, even if two
-- matcher runs or a run and a seller click race (the matcher also holds the shop's matching lock).
CREATE UNIQUE INDEX IF NOT EXISTS "payment_matches_live_uq" ON "gumapay"."payment_matches" ("transaction_id") WHERE "outcome" IN ('proposed', 'confirmed');
