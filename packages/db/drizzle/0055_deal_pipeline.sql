-- GumaChat pipeline and cross-channel identity (docs: "Guma OS workflow review", 15 December 2026).
-- Additive only: one new table and one new index. No existing row or column changes.
--
-- deals: one sale in progress with one buyer, from the first chat message to delivery.
--   NEW_LEAD → INTERESTED → QUOTED → PAYMENT_PENDING → CLOSED_WON → FULFILLED, with CLOSED_LOST
--   off the loop. Stage order and legal moves live in packages/db/src/types/deal-pipeline.ts.
--   A chat has at most one deal still being worked; paid and delivered deals stay as history.
--
-- Cross-channel identity uses social_threads.customer_id, which has existed since the inbox was
-- built but was never filled in. Each Messenger, Instagram or WhatsApp chat is tied to the
-- shop's customer record once the buyer's phone is known, so one buyer on three channels is one
-- customer. The new index makes "every chat of this customer" one lookup.

CREATE TABLE IF NOT EXISTS "deals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
  "social_thread_id" uuid REFERENCES "social_threads"("id") ON DELETE SET NULL,
  "customer_id" uuid REFERENCES "customers"("id") ON DELETE SET NULL,
  "stage" varchar(20) DEFAULT 'NEW_LEAD' NOT NULL,
  "items" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "total_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
  "checkout_link_id" uuid REFERENCES "checkout_links"("id") ON DELETE SET NULL,
  "order_id" uuid REFERENCES "orders"("id") ON DELETE SET NULL,
  "lost_reason" varchar(200),
  "followup_scheduled_at" timestamp with time zone,
  "repeat_nudge_sent_at" timestamp with time zone,
  "closed_at" timestamp with time zone,
  "fulfilled_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "deals_stage_check" CHECK ("stage" IN ('NEW_LEAD', 'INTERESTED', 'QUOTED', 'PAYMENT_PENDING', 'CLOSED_WON', 'FULFILLED', 'CLOSED_LOST'))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deals_board_idx" ON "deals" ("tenant_id", "stage", "updated_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deals_thread_idx" ON "deals" ("social_thread_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deals_customer_idx" ON "deals" ("tenant_id", "customer_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deals_order_idx" ON "deals" ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deals_one_active_per_thread_idx" ON "deals" ("social_thread_id") WHERE "stage" IN ('NEW_LEAD', 'INTERESTED', 'QUOTED', 'PAYMENT_PENDING');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_threads_customer_idx" ON "social_threads" ("tenant_id", "customer_id");
