import type { Context } from "hono";
import { timingSafeEqualString } from "./lib/crypto";
import { verifyMetaSignature } from "./lib/meta-signature";

/**
 * Slice 2 of docs/GUMACHAT-ENGINE-SPEC.md: receive and forward.
 *
 * The engine takes Meta's webhooks (Messenger + Instagram, and WhatsApp), checks the signature,
 * and passes the original signed body, unchanged, to GumaKart admin's existing route. Admin still
 * saves the message, notifies the seller and runs the closer, so buyers see no change.
 *
 * Slice 3: for shops switched to the engine, src/intake.ts saves and queues their messages before
 * the forward. Admin skips any message that is already saved (recordSocialMessage → created: false),
 * so it leaves those to the engine and answers the rest as before.
 *
 * Meta's delivery rule is kept: the engine answers 200 only when admin did. Any failure answers
 * 502, so Meta retries; admin ignores repeats, so a retry never doubles a message.
 */
export type Channel = "meta" | "whatsapp";

export type WebhookEnv = {
  META_APP_SECRET?: string;
  META_VERIFY_TOKEN?: string;
  WHATSAPP_APP_SECRET?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
  /** Where admin lives, e.g. https://admin.guma.one. Webhooks are forwarded to <origin>/api/webhooks/<channel>. */
  ADMIN_WEBHOOK_ORIGIN?: string;
  /** Milliseconds to wait for admin. Default 10 000. */
  ADMIN_FORWARD_TIMEOUT_MS?: string;
};

/** Marks a forwarded request so the engine never forwards to itself by mistake. */
export const FORWARDED_HEADER = "x-gumachat-engine-forwarded";
export const MAX_BODY_BYTES = 1_000_000;
const DEFAULT_TIMEOUT_MS = 10_000;

function trimmed(value: string | undefined): string | null {
  const v = value?.trim();
  return v ? v : null;
}

/** Same fallbacks as admin: WhatsApp may use its own Meta app, else the main one. */
export function appSecret(env: WebhookEnv, channel: Channel): string | null {
  if (channel === "whatsapp") return trimmed(env.WHATSAPP_APP_SECRET) ?? trimmed(env.META_APP_SECRET);
  return trimmed(env.META_APP_SECRET);
}

export function verifyToken(env: WebhookEnv, channel: Channel): string | null {
  if (channel === "whatsapp") return trimmed(env.WHATSAPP_VERIFY_TOKEN) ?? trimmed(env.META_VERIFY_TOKEN);
  return trimmed(env.META_VERIFY_TOKEN);
}

/** https only, except plain http on localhost for local runs. Anything else means "not configured". */
export function adminWebhookUrl(env: WebhookEnv, channel: Channel): string | null {
  const origin = trimmed(env.ADMIN_WEBHOOK_ORIGIN);
  if (!origin) return null;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
  return `${url.origin}/api/webhooks/${channel}`;
}

function timeoutMs(env: WebhookEnv): number {
  const n = Number(env.ADMIN_FORWARD_TIMEOUT_MS);
  return Number.isFinite(n) && n >= 1_000 && n <= 25_000 ? n : DEFAULT_TIMEOUT_MS;
}

/** Counts what Meta sent, for the log line. Never logs message text or buyer ids. */
export function describeBody(raw: string): { object: string | null; entries: number } {
  try {
    const body = JSON.parse(raw) as { object?: unknown; entry?: unknown };
    return { object: typeof body.object === "string" ? body.object : null, entries: Array.isArray(body.entry) ? body.entry.length : 0 };
  } catch {
    return { object: null, entries: 0 };
  }
}

/** GET: Meta's subscription check. Answers hub.challenge when hub.verify_token matches. */
export function handleVerify(c: Context, env: WebhookEnv, channel: Channel): Response {
  const token = verifyToken(env, channel);
  const mode = c.req.query("hub.mode");
  const given = c.req.query("hub.verify_token") ?? "";
  if (token && mode === "subscribe" && timingSafeEqualString(given, token)) {
    return new Response(c.req.query("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

/** POST: check the signature, then forward the original body to admin. */
export interface InboundOptions {
  fetcher?: typeof fetch;
  /**
   * Slice 3: runs after the signature check, before the forward (src/intake.ts). Whatever it
   * does, the body is still forwarded: a failure here leaves every message to admin.
   */
  beforeForward?: (body: unknown) => Promise<Record<string, number> | void>;
}

export async function handleInbound(c: Context, env: WebhookEnv, channel: Channel, opts: InboundOptions = {}): Promise<Response> {
  const fetcher = opts.fetcher ?? fetch;
  if (c.req.header(FORWARDED_HEADER)) {
    console.error(`[gumachat-engine] ${channel}: refused a request the engine forwarded itself; check ADMIN_WEBHOOK_ORIGIN`);
    return c.json({ ok: false, error: "Forward loop" }, 508);
  }
  const secret = appSecret(env, channel);
  const target = adminWebhookUrl(env, channel);
  if (!secret || !target) return c.json({ ok: false, error: "Not configured" }, 503);

  const declared = Number(c.req.header("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return c.json({ ok: false, error: "Too large" }, 413);
  const raw = await c.req.text();
  if (raw.length > MAX_BODY_BYTES) return c.json({ ok: false, error: "Too large" }, 413);

  const signature = c.req.header("x-hub-signature-256") ?? null;
  if (!(await verifyMetaSignature(raw, signature, secret))) {
    return c.json({ ok: false, error: "Bad signature" }, 401);
  }

  const { object, entries } = describeBody(raw);
  let intake: Record<string, number> | undefined;
  if (opts.beforeForward) {
    try {
      const body: unknown = JSON.parse(raw);
      intake = (await opts.beforeForward(body)) ?? undefined;
    } catch (error) {
      console.error(`[gumachat-engine] ${channel}: intake failed; admin gets every message`, error instanceof Error ? error.message : error);
    }
  }
  const started = Date.now();
  let status = 0;
  try {
    const res = await fetcher(target, {
      method: "POST",
      headers: {
        "content-type": c.req.header("content-type") ?? "application/json",
        "x-hub-signature-256": signature!,
        [FORWARDED_HEADER]: "1",
      },
      body: raw,
      signal: AbortSignal.timeout(timeoutMs(env)),
    });
    status = res.status;
    // Drain the body so the connection is released; admin's reply is not passed to Meta.
    await res.arrayBuffer().catch(() => undefined);
  } catch (error) {
    const reason = error instanceof Error ? error.name : "error";
    console.error(JSON.stringify({ at: "gumachat-engine.forward", channel, object, entries, ok: false, reason, ms: Date.now() - started }));
    return c.json({ ok: false, error: "Admin unreachable" }, 502);
  }
  const ok = status >= 200 && status < 300;
  const log = JSON.stringify({ at: "gumachat-engine.forward", channel, object, entries, ok, admin: status, ms: Date.now() - started, ...(intake ? { intake } : {}) });
  if (ok) console.log(log);
  else console.error(log);
  if (!ok) return c.json({ ok: false, error: "Admin refused", admin: status }, 502);
  return c.json({ ok: true, forwarded: true });
}
