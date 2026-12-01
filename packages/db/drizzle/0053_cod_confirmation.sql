-- COD follow-up (docs/COD-FOLLOW-UP.md). Additive only.
--
-- A COD delivery order can be confirmed before the seller packs it: by the buyer (one tap on their order
-- page) or by the seller (after a call or text). Unconfirmed COD orders sit in their own "Confirm COD"
-- queue, and packing them needs a confirmation (or the seller's one-tap override, which confirms).
-- cod_confirmation is NULL when no confirmation is needed: not COD, pickup, POS, marketplace, or the shop
-- turned it off. It's separate from payment_state (cash is still collected on delivery).

ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "cod_confirmation" varchar(12)
	CHECK ("cod_confirmation" IS NULL OR "cod_confirmation" IN ('pending', 'confirmed', 'unreachable'));--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "cod_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "cod_confirmed_by" varchar(8)
	CHECK ("cod_confirmed_by" IS NULL OR "cod_confirmed_by" IN ('buyer', 'seller'));--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "cod_attempts" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "cod_last_attempt_at" timestamp with time zone;--> statement-breakpoint

-- The queue: open COD orders still waiting for a confirmation, per shop.
CREATE INDEX IF NOT EXISTS "orders_cod_confirm_queue_idx" ON "orders" ("tenant_id", "created_at")
	WHERE "cod_confirmation" IN ('pending', 'unreachable');--> statement-breakpoint

-- Existing open, unpacked COD delivery orders join the queue so sellers see them once.
UPDATE "orders" SET "cod_confirmation" = 'pending'
WHERE "cod_confirmation" IS NULL
	AND "payment_method" = 'cod'
	AND "order_state" = 'open'
	AND "payment_state" = 'cod_due'
	AND "fulfillment_state" = 'unfulfilled'
	AND COALESCE("delivery_type", 'delivery') <> 'pickup'
	AND COALESCE("source_channel", 'storefront') NOT IN ('pos', 'marketplace');
