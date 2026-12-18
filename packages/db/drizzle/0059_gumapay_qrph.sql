-- Phase 36e: GumaPay "Scan to pay" (docs/PHASE-36-GUMAPAY-SPEC.md). Additive only.
--
-- The QR Ph code a shop's own GCash / Maya / bank app issued. For each order GumaPay makes a copy with
-- the amount and order number filled in; the account fields (where the money lands) are kept as issued,
-- so the buyer pays the shop directly. Buyers see it only after the seller confirmed a ₱1 test payment.

CREATE TABLE IF NOT EXISTS "gumapay"."qrph_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	-- gcash | maya | bank, matching tenants.settings_json.payments.receiving
	"account_key" varchar(40) NOT NULL,
	-- The QR string exactly as issued (CRC checked on save).
	"payload" text NOT NULL,
	"merchant_name" varchar(25),
	"kind" varchar(8) NOT NULL CHECK ("kind" IN ('p2m', 'p2p', 'unknown')),
	-- Set when the seller confirms a ₱1 test payment arrived with the amount filled in.
	"verified_at" timestamp with time zone,
	"verified_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
-- One live code per account.
CREATE UNIQUE INDEX IF NOT EXISTS "qrph_sources_active_uq" ON "gumapay"."qrph_sources" ("tenant_id", "account_key") WHERE "is_active";
