-- Phase 36c: GumaPay COD remittance reconciliation (docs/PHASE-36-GUMAPAY-SPEC.md). Additive only.
--
-- A courier's remittance report is uploaded like a statement (same import record, kind = cod_remittance,
-- account_key = the courier). Each parcel line is kept so it can be matched to a delivered COD order.
-- Nothing here changes an order's payment state: delivered COD stays paid as today (decision D3).

ALTER TABLE "gumapay"."statement_imports" ADD COLUMN IF NOT EXISTS "kind" varchar(16) DEFAULT 'statement' NOT NULL
	CHECK ("kind" IN ('statement', 'cod_remittance'));--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "gumapay"."cod_remittance_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"import_id" uuid REFERENCES "gumapay"."statement_imports"("id") ON DELETE CASCADE,
	-- GumaKart courier code (jnt_ph, lbc, flash_ph…) or bayango / lalamove / grab / other.
	"courier" varchar(24) NOT NULL,
	-- Letters and digits only, upper case.
	"waybill" varchar(64) NOT NULL,
	"collected_amount" numeric(12, 2) NOT NULL CHECK ("collected_amount" > 0),
	"fees_amount" numeric(12, 2) DEFAULT 0 NOT NULL CHECK ("fees_amount" >= 0),
	"net_amount" numeric(12, 2) DEFAULT 0 NOT NULL CHECK ("net_amount" >= 0),
	"remitted_at" timestamp with time zone,
	-- The report's own reference or description; may hold the order number.
	"reference" varchar(200),
	"row_number" integer,
	"status" varchar(10) DEFAULT 'unknown' NOT NULL CHECK ("status" IN ('matched', 'unknown', 'not_due', 'dismissed')),
	"order_id" uuid REFERENCES "orders"("id") ON DELETE SET NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
-- The same parcel in two remittance files is saved once: the second is counted as a duplicate.
CREATE UNIQUE INDEX IF NOT EXISTS "cod_remittance_lines_waybill_uq" ON "gumapay"."cod_remittance_lines" ("tenant_id", "courier", "waybill");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cod_remittance_lines_import_idx" ON "gumapay"."cod_remittance_lines" ("import_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cod_remittance_lines_review_idx" ON "gumapay"."cod_remittance_lines" ("tenant_id", "status")
	WHERE "status" IN ('unknown', 'not_due');--> statement-breakpoint

-- One row per delivered COD parcel: what the courier owes the shop. A receivable, not a balance
-- GumaPay holds. Made by the GumaPay cron when a COD order is delivered (no trigger on orders).
CREATE TABLE IF NOT EXISTS "gumapay"."cod_expectations" (
	"order_id" uuid PRIMARY KEY NOT NULL REFERENCES "orders"("id") ON DELETE CASCADE,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"courier" varchar(24),
	"waybill" varchar(64),
	"expected_amount" numeric(12, 2) NOT NULL CHECK ("expected_amount" >= 0),
	"delivered_at" timestamp with time zone NOT NULL,
	"due_by" timestamp with time zone NOT NULL,
	"status" varchar(10) DEFAULT 'expected' NOT NULL CHECK ("status" IN ('expected', 'remitted', 'short', 'overdue', 'not_due')),
	"remitted_amount" numeric(12, 2),
	"fees_amount" numeric(12, 2),
	"remittance_line_id" uuid REFERENCES "gumapay"."cod_remittance_lines"("id") ON DELETE SET NULL,
	"source" varchar(10) CHECK ("source" IN ('file', 'seller', 'connector')),
	-- The seller ticked "Cash received" (own rider, walk-in).
	"seller_received_at" timestamp with time zone,
	"seller_received_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	-- First time the parcel passed its window with nothing remitted (set once).
	"overdue_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cod_expectations_open_idx" ON "gumapay"."cod_expectations" ("tenant_id", "status", "due_by")
	WHERE "status" IN ('expected', 'short', 'overdue');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cod_expectations_tenant_idx" ON "gumapay"."cod_expectations" ("tenant_id", "delivered_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cod_expectations_waybill_idx" ON "gumapay"."cod_expectations" ("tenant_id", "waybill") WHERE "waybill" IS NOT NULL;
