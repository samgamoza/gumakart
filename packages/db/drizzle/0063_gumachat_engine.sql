-- GumaChat engine slice 3 (docs/GUMACHAT-ENGINE-SPEC.md). Additive only.
--
-- Which backend answers a shop's chats. No row, or 'admin', means GumaKart admin as today; 'engine'
-- means the GumaChat engine saves the shop's messages and runs the closer from its queue.

CREATE TABLE IF NOT EXISTS "chat_engine_settings" (
	"tenant_id" uuid PRIMARY KEY NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
	"engine" varchar(10) DEFAULT 'admin' NOT NULL CHECK ("engine" IN ('admin', 'engine')),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
