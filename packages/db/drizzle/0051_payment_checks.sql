-- Phase 35a: payment screenshot pre-check (docs/PHASE-35-SPEC.md). Additive only.
--
-- One row per payment screenshot a buyer submits. A background job (admin cron payment-checks) reads
-- the screenshot with a vision model, compares what it read with the order in code, and stores the
-- result for the seller. It never confirms a payment: the seller still presses Confirm payment.

CREATE TABLE IF NOT EXISTS "payment_proof_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE CASCADE,
	"proof_url" text NOT NULL,
	"status" varchar(12) DEFAULT 'queued' NOT NULL
		CHECK ("status" IN ('queued', 'done', 'unreadable', 'failed', 'skipped')),
	-- Overall result for the seller: match = everything read and nothing to check; check = see flags.
	"verdict" varchar(10) CHECK ("verdict" IN ('match', 'check', 'unreadable')),
	"skip_reason" varchar(20),
	"attempts" smallint DEFAULT 0 NOT NULL,
	"wallet" varchar(12),
	"amount" numeric(12, 2),
	"reference" varchar(64),
	"paid_at" timestamp with time zone,
	-- Cleared after 180 days by the same cron; amounts and flags stay.
	"recipient_name" varchar(120),
	"recipient_last4" varchar(4),
	"image_software" varchar(80),
	-- [{code, severity: "warn" | "note", text}]
	"flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"model" varchar(40),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_at" timestamp with time zone
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_proof_checks_order_idx" ON "payment_proof_checks" ("order_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_proof_checks_queue_idx" ON "payment_proof_checks" ("created_at") WHERE "status" = 'queued';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_proof_checks_ref_idx" ON "payment_proof_checks" ("wallet", "reference") WHERE "reference" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payment_proof_checks_tenant_month_idx" ON "payment_proof_checks" ("tenant_id", "created_at");
