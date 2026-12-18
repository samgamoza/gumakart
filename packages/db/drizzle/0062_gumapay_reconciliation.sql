-- Phase 36d: GumaPay reconciliation report runs (docs/PHASE-36-GUMAPAY-SPEC.md). Additive only.
--
-- A seller can save the report for a period. The saved copy keeps its totals and rows as they were, so it
-- reads back the same after a later match is confirmed, undone or reversed.

CREATE TABLE IF NOT EXISTS "gumapay"."reconciliation_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"period_from" timestamp with time zone NOT NULL,
	"period_to" timestamp with time zone NOT NULL,
	"period_label" varchar(60) NOT NULL,
	-- gcash | maya | bank, or null for every account.
	"account_key" varchar(40),
	-- A branch, or null for the whole shop. The branch's name is also kept in the report itself.
	"location_id" uuid REFERENCES "locations"("id") ON DELETE SET NULL,
	"totals_json" jsonb NOT NULL,
	-- The whole report as it was built (engine ReconciliationReport), rows included.
	"report_json" jsonb NOT NULL,
	"row_count" integer NOT NULL CHECK ("row_count" >= 0),
	"created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"created_by_name" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CHECK ("period_to" > "period_from")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reconciliation_runs_tenant_idx" ON "gumapay"."reconciliation_runs" ("tenant_id", "created_at");
