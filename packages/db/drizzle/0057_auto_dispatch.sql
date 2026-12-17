-- GUMA OS auto-dispatch (17 December 2026): when a delivery order is ready (paid, or COD confirmed),
-- GumaKart books a rider itself, BayanGo first and Lalamove / Grab as backups, and moves the order
-- to a backup when no BayanGo rider takes it. Each try is one row here, so a job never retries
-- without limit and a BayanGo booking is failed over only once. Additive.

CREATE TABLE IF NOT EXISTS "auto_dispatch_attempts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE cascade,
  -- book: a normal automatic booking; failover: BayanGo had no rider, so a backup was tried.
  "kind" varchar(12) NOT NULL,
  -- booked | failed | skipped
  "outcome" varchar(12) NOT NULL,
  "provider" varchar(20),
  "error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "auto_dispatch_attempts_order_idx" ON "auto_dispatch_attempts" ("order_id", "created_at");
CREATE INDEX IF NOT EXISTS "auto_dispatch_attempts_tenant_idx" ON "auto_dispatch_attempts" ("tenant_id", "created_at");
