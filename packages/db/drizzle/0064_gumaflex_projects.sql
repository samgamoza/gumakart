-- GumaFlex: projects saved to the Guma One account (docs/GUMAFLEX-SYNC.md). Additive only.
--
-- GumaFlex keeps a seller's workspaces and projects in the browser. These tables keep a copy
-- for the account, so the same work opens on another phone or computer. Rows belong to the
-- signed-in user, not the shop: a Guma One account need not have a shop.
--
-- flex_docs:  one row per workspace or project. "data" is the document as the app saved it,
--             with every photo replaced by the hash of a row in flex_files.
--             "updated_ms" is the app's own clock; the newer copy wins.
--             A deleted document keeps its row, with deleted_at set, so other devices remove it.
-- flex_files: the photos, stored once per user under flex/<user_id>/<sha256> in the uploads bucket.

CREATE TABLE IF NOT EXISTS "flex_docs" (
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"kind" varchar(12) NOT NULL CHECK ("kind" IN ('workspace', 'project')),
	"id" varchar(64) NOT NULL,
	"data" jsonb NOT NULL,
	"updated_ms" bigint NOT NULL,
	"deleted_at" timestamp with time zone,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "flex_docs_pk" PRIMARY KEY ("user_id", "kind", "id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "flex_files" (
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"hash" varchar(64) NOT NULL,
	"size" integer NOT NULL,
	"content_type" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "flex_files_pk" PRIMARY KEY ("user_id", "hash")
);
