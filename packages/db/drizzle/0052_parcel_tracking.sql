-- Parcel tracking Phase 1 (docs/PARCEL-TRACKING.md). Additive only.
--
-- shipments: one parcel with a courier waybill, attached to an order or standalone (a sale closed in
-- chat with no GumaKart order). Registered with one tracking provider (17TRACK); the provider key and
-- registration details stay server-side. Correcting a waybill makes a NEW row and marks the old one
-- replaced, so late carrier events for the old number never touch the replacement.
-- shipment_events: carrier scans, deduplicated per shipment by event_key. The shipment's current
-- delivery status is recomputed from all its events, so replayed and out-of-order events can't move it
-- backwards. Delivery status is separate from the order's payment and COD state.

CREATE TABLE IF NOT EXISTS "shipments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"order_id" uuid REFERENCES "orders"("id") ON DELETE SET NULL,
	"delivery_id" uuid REFERENCES "deliveries"("id") ON DELETE SET NULL,
	-- Standalone parcels: the seller's own note. Never shown on the public page.
	"seller_reference" varchar(120),
	"courier_code" varchar(20) NOT NULL,
	"courier_name" varchar(60) NOT NULL,
	"tracking_number" varchar(64) NOT NULL,
	-- Opaque token in the public tracking link /t/<token>.
	"public_token" varchar(40) NOT NULL,
	"provider" varchar(12),
	"provider_carrier" integer,
	"registration_state" varchar(12) DEFAULT 'pending' NOT NULL
		CHECK ("registration_state" IN ('pending', 'registered', 'failed', 'unsupported')),
	"registration_error" varchar(300),
	"registration_attempts" smallint DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"registered_at" timestamp with time zone,
	"delivery_status" varchar(20) DEFAULT 'awaiting_first_scan' NOT NULL
		CHECK ("delivery_status" IN ('awaiting_first_scan', 'in_transit', 'out_for_delivery', 'delivered', 'failed_attempt', 'returned', 'unknown')),
	-- Carrier time of the scan that set delivery_status, and of the newest scan.
	"status_at" timestamp with time zone,
	"last_scan_at" timestamp with time zone,
	"last_scan_message" varchar(500),
	"last_checked_at" timestamp with time zone,
	"replaced_at" timestamp with time zone,
	"replaced_by_id" uuid REFERENCES "shipments"("id") ON DELETE SET NULL,
	-- The provider should stop tracking this number (it was replaced); cleared once done.
	"stop_pending" boolean DEFAULT false NOT NULL,
	"created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "shipments_public_token_idx" ON "shipments" ("public_token");--> statement-breakpoint
-- One live parcel per shop + courier + waybill + order (standalone = no order). One parcel can carry
-- several orders from the same buyer, so the same waybill may be live on more than one order.
CREATE UNIQUE INDEX IF NOT EXISTS "shipments_tenant_waybill_live_idx" ON "shipments" ("tenant_id", "courier_code", "tracking_number", coalesce("order_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "replaced_at" IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shipments_tenant_created_idx" ON "shipments" ("tenant_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shipments_order_idx" ON "shipments" ("order_id") WHERE "order_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shipments_number_idx" ON "shipments" ("tracking_number") WHERE "replaced_at" IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shipments_registration_queue_idx" ON "shipments" ("next_attempt_at") WHERE "registration_state" = 'pending' AND "replaced_at" IS NULL;--> statement-breakpoint
-- Background jobs: the 12-hourly refresh of moving parcels and the stop-tracking queue.
CREATE INDEX IF NOT EXISTS "shipments_refresh_idx" ON "shipments" ("last_checked_at") WHERE "registration_state" = 'registered' AND "replaced_at" IS NULL AND "delivery_status" NOT IN ('delivered', 'returned');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shipments_stop_pending_idx" ON "shipments" ("id") WHERE "stop_pending" = true;--> statement-breakpoint
-- Needs attention: live parcels per shop by status.
CREATE INDEX IF NOT EXISTS "shipments_tenant_attention_idx" ON "shipments" ("tenant_id", "delivery_status", "registration_state") WHERE "replaced_at" IS NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "shipment_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"shipment_id" uuid NOT NULL REFERENCES "shipments"("id") ON DELETE CASCADE,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"occurred_at" timestamp with time zone NOT NULL,
	"status" varchar(20) NOT NULL,
	-- The carrier's own stage / sub-status code, kept as sent.
	"raw_status" varchar(60),
	"description" varchar(500) NOT NULL,
	"location" varchar(200),
	"event_key" varchar(64) NOT NULL,
	"source" varchar(12) NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "shipment_events_key_idx" ON "shipment_events" ("shipment_id", "event_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shipment_events_timeline_idx" ON "shipment_events" ("shipment_id", "occurred_at");
