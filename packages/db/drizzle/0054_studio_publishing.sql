-- Studio auto-posting, phase 1 (docs/STUDIO-AUTOPOST-PLAN.md). Additive only.
--
-- A content_queue post can now be published to a connected Facebook Page or Instagram account at a time
-- the seller picks. Nothing publishes without a person approving it (approved_by / approved_at).
-- publish_state is NULL for posts the seller still publishes by hand (the existing Studio flow).
--   approved   → approved, no time set yet
--   scheduled  → approved with a time; the cron picks it up when due
--   publishing → claimed by a cron run; if it stays here the run died mid-publish, so it is marked failed
--                (never retried: Meta may already have posted it)
--   published  → external_post_id / permalink stored
--   failed     → last_error says why; the seller can edit and schedule again
--   cancelled  → the seller withdrew it

ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "social_account_id" uuid
	REFERENCES "social_accounts"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "publish_kind" varchar(12)
	CHECK ("publish_kind" IS NULL OR "publish_kind" IN ('text', 'photo', 'carousel', 'video', 'reel'));--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "media_urls" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "link_url" text;--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "product_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "publish_state" varchar(12)
	CHECK ("publish_state" IS NULL OR "publish_state" IN ('approved', 'scheduled', 'publishing', 'published', 'failed', 'cancelled'));--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "approved_by" uuid REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "publish_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "publish_attempts" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "next_attempt_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "last_error" varchar(300);--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "external_post_id" varchar(120);--> statement-breakpoint
ALTER TABLE "content_queue" ADD COLUMN IF NOT EXISTS "permalink" text;--> statement-breakpoint

-- The publisher's queue: scheduled posts by due time.
CREATE INDEX IF NOT EXISTS "content_queue_publish_due_idx" ON "content_queue" ("scheduled_for")
	WHERE "publish_state" = 'scheduled';--> statement-breakpoint
-- Stuck-run sweep.
CREATE INDEX IF NOT EXISTS "content_queue_publishing_idx" ON "content_queue" ("publish_started_at")
	WHERE "publish_state" = 'publishing';--> statement-breakpoint
-- One platform post belongs to one queue row.
CREATE UNIQUE INDEX IF NOT EXISTS "content_queue_external_post_idx" ON "content_queue" ("social_account_id", "external_post_id")
	WHERE "external_post_id" IS NOT NULL;
