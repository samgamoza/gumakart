import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { getDb } from "@gumakart/db";
import type { Hyperdrive } from "./workers-types";
import { ENGINE_OFF_RESPONSE, engineMode, isEngineOn } from "./lib/mode";
import { timingSafeEqualString } from "./lib/crypto";

/**
 * GumaChat engine, slice 1 of docs/GUMACHAT-ENGINE-SPEC.md: the worker exists, builds against
 * GumaKart's packages and reports its mode. Webhooks (slice 2) and the queue and closer (slice 3)
 * are not here yet.
 */
export type EngineBindings = {
  HYPERDRIVE?: Hyperdrive;
  GUMACHAT_ENGINE?: string;
  /** Secret. Guards /health/db; when unset that route does not exist. */
  ENGINE_ADMIN_KEY?: string;
};

export const ENGINE_SLICE = 1;

export const app = new Hono<{ Bindings: EngineBindings }>();

// Liveness and mode, before the on switch so deploys and GumaKart can probe it.
app.get("/", (c) =>
  c.json({
    service: "gumachat-engine",
    mode: engineMode(c.env ?? {}),
    slice: ENGINE_SLICE,
    timestamp: new Date().toISOString(),
  }),
);

// Database reachability through Hyperdrive. Admin-key only: it opens a real connection.
app.get("/health/db", async (c) => {
  const key = c.env?.ENGINE_ADMIN_KEY;
  if (!key) return c.notFound();
  const given = (c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!given || !timingSafeEqualString(given, key)) return c.json({ error: "Unauthorized" }, 401);
  const started = Date.now();
  try {
    await getDb().execute(sql`select 1`);
    return c.json({ db: "ok", ms: Date.now() - started });
  } catch (error) {
    console.error("[gumachat-engine] db health failed", error);
    return c.json({ db: "error", ms: Date.now() - started }, 503);
  }
});

// Everything else stays closed until the engine is switched on, and then has nothing yet.
app.all("*", (c) => {
  if (!isEngineOn(c.env ?? {})) return c.json(ENGINE_OFF_RESPONSE, 503);
  return c.json({ error: "Not found" }, 404);
});
