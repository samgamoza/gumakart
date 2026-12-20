import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { getDb } from "@gumakart/db";
import { answerInboundMessage, type InboundJob } from "@gumakart/chat-runner";
import type { Hyperdrive, Queue } from "./workers-types";
import { intake } from "./intake";
import { ENGINE_OFF_RESPONSE, engineMode, isEngineOn } from "./lib/mode";
import { timingSafeEqualString } from "./lib/crypto";
import { handleInbound, handleVerify, type Channel, type WebhookEnv } from "./webhooks";

/**
 * GumaChat engine (docs/GUMACHAT-ENGINE-SPEC.md).
 * Slice 1: the worker builds against GumaKart's packages and reports its mode.
 * Slice 2: Meta and WhatsApp webhooks are checked and forwarded to admin (src/webhooks.ts).
 * Slice 3: for shops switched to the engine, messages are saved here and answered from the queue
 * by GumaKart's closer (src/intake.ts, src/consumer.ts). Every other shop is still answered by admin.
 */
export type EngineBindings = WebhookEnv & {
  HYPERDRIVE?: Hyperdrive;
  GUMACHAT_ENGINE?: string;
  /** Secret. Guards /health/db; when unset that route does not exist. */
  ENGINE_ADMIN_KEY?: string;
  /** Slice 3. Without it the engine saves nothing and forwards everything, as in slice 2. */
  INBOUND_QUEUE?: Queue<InboundJob>;
};

export const ENGINE_SLICE = 3;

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

// Webhooks: closed while the engine is off, like every route below.
for (const channel of ["meta", "whatsapp"] as Channel[]) {
  app.get(`/webhooks/${channel}`, (c) => {
    if (!isEngineOn(c.env ?? {})) return c.json(ENGINE_OFF_RESPONSE, 503);
    return handleVerify(c, c.env ?? {}, channel);
  });
  app.post(`/webhooks/${channel}`, (c) => {
    if (!isEngineOn(c.env ?? {})) return c.json(ENGINE_OFF_RESPONSE, 503);
    const queue = c.env?.INBOUND_QUEUE;
    return handleInbound(c, c.env ?? {}, channel, {
      beforeForward: queue
        ? async (body) => {
            const result = await intake(channel, body, {
              enqueue: (job) => queue.send(job, { contentType: "json" }),
              runNow: (job) => {
                const run = answerInboundMessage(job).catch((error) => console.error("[gumachat-engine] direct answer failed", error));
                try {
                  c.executionCtx.waitUntil(run);
                } catch {
                  void run;
                }
              },
            });
            return { ...result };
          }
        : undefined,
    });
  });
}

// Everything else stays closed until the engine is switched on, and then does not exist.
app.all("*", (c) => {
  if (!isEngineOn(c.env ?? {})) return c.json(ENGINE_OFF_RESPONSE, 503);
  return c.json({ error: "Not found" }, 404);
});
