-- Phase 36a: GumaPay statement import (docs/PHASE-36-GUMAPAY-SPEC.md). Additive only.
--
-- A seller uploads a GCash / Maya / bank statement (CSV). GumaPay keeps only the incoming payments
-- (and outgoing lines that may reverse one), so a later slice can match them to orders. Personal
-- outgoing lines are dropped while reading and never stored. The uploaded file is not kept.
-- Nothing here changes an order: the seller still confirms every payment.
--
-- GumaPay's tables live in their own schema so the module can be lifted out later.

CREATE SCHEMA IF NOT EXISTS "gumapay";--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "gumapay"."statement_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	-- gcash | maya | bank, from tenants.settings_json.payments.receiving
	"account_key" varchar(40) NOT NULL,
	"source" varchar(12) NOT NULL CHECK ("source" IN ('csv', 'connector')),
	"file_name" varchar(255),
	"file_sha256" char(64),
	-- The confirmed column map and the file's headers, reused for the next file with the same headers.
	"column_map" jsonb,
	"period_start" timestamp with time zone,
	"period_end" timestamp with time zone,
	"rows_read" integer DEFAULT 0 NOT NULL,
	"rows_saved" integer DEFAULT 0 NOT NULL,
	"rows_duplicate" integer DEFAULT 0 NOT NULL,
	"rows_skipped" integer DEFAULT 0 NOT NULL,
	"outgoing_dropped" integer DEFAULT 0 NOT NULL,
	-- [{reason, count, rows: [first few row numbers]}]
	"skipped_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" varchar(12) DEFAULT 'done' NOT NULL CHECK ("status" IN ('done', 'deleted')),
	"created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "statement_imports_tenant_idx" ON "gumapay"."statement_imports" ("tenant_id", "created_at");--> statement-breakpoint
-- The same file can't be imported twice (until that import is deleted).
CREATE UNIQUE INDEX IF NOT EXISTS "statement_imports_file_uq" ON "gumapay"."statement_imports" ("tenant_id", "file_sha256")
	WHERE "file_sha256" IS NOT NULL AND "status" <> 'deleted';--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "gumapay"."transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"import_id" uuid REFERENCES "gumapay"."statement_imports"("id") ON DELETE CASCADE,
	"account_key" varchar(40) NOT NULL,
	"direction" varchar(3) NOT NULL CHECK ("direction" IN ('in', 'out')),
	"amount" numeric(12, 2) NOT NULL CHECK ("amount" > 0),
	"currency" char(3) DEFAULT 'PHP' NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	-- Letters and digits only; set only when the value looks like a transaction id.
	"provider_reference" varchar(64),
	"memo" text,
	-- Cleared after 180 days; amounts and references stay.
	"counterparty_name" varchar(120),
	"counterparty_last4" varchar(4),
	"line_hash" char(64) NOT NULL,
	"status" varchar(12) DEFAULT 'unmatched' NOT NULL
		CHECK ("status" IN ('unmatched', 'proposed', 'partial', 'matched', 'ambiguous', 'ignored', 'reversed')),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
-- Duplicate protection: a provider reference once per account and direction (a reversal can reuse
-- the reference of the payment it undoes), and a content hash once per account.
CREATE UNIQUE INDEX IF NOT EXISTS "transactions_ref_uq" ON "gumapay"."transactions" ("tenant_id", "account_key", "direction", "provider_reference")
	WHERE "provider_reference" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "transactions_hash_uq" ON "gumapay"."transactions" ("tenant_id", "account_key", "line_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transactions_import_idx" ON "gumapay"."transactions" ("import_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transactions_open_idx" ON "gumapay"."transactions" ("tenant_id", "status", "occurred_at")
	WHERE "status" IN ('unmatched', 'proposed', 'partial', 'ambiguous');
