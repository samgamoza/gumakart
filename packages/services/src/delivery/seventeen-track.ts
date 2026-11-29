/**
 * Parcel tracking Phase 1: the 17TRACK Tracking API v2.4 client (server-side only).
 *
 * Docs: https://api.17track.net/en/doc?version=v2.4 (read 2026-11-29). POST JSON arrays to
 * https://api.17track.net/track/v2.4/<endpoint> with the `17token` header. Max 40 numbers per call,
 * 3 requests/s. Each call answers HTTP 200 with {code, data: {accepted[], rejected[]}}; a rejected
 * item carries {error: {code, message}}.
 *
 * The key (SEVENTEEN_TRACK_API_KEY) also signs webhooks; it never leaves the server.
 */

export const SEVENTEEN_TRACK_BASE = "https://api.17track.net/track/v2.4";

/** "Already registered": a re-register is a no-op success, never a duplicate. */
export const ERR_ALREADY_REGISTERED = -18019901;
const ERR_FORMAT_INVALID = -18010012;
const ERR_CARRIER_NOT_DETECTED = -18019903;
const ERR_QUOTA = -18019908;

export interface SeventeenTrackItem {
  number: string;
  carrier?: number;
}

export interface RegisterOutcome {
  number: string;
  /** The provider already had it (another parcel, or registered before and possibly stopped). */
  alreadyRegistered?: boolean;
  /** registered: on the provider; failed: won't work without a change (bad number / carrier); retry: try later. */
  result: "registered" | "failed" | "retry";
  carrier: number | null;
  error: string | null;
}

export class SeventeenTrackError extends Error {
  constructor(
    message: string,
    /** Transient (network, 429, 5xx, quota): safe to retry later. */
    readonly retryable: boolean
  ) {
    super(message);
    this.name = "SeventeenTrackError";
  }
}

type Fetch = typeof fetch;

/** A hung provider must not hold a seller's save (or the cron) open. */
export const SEVENTEEN_TRACK_TIMEOUT_MS = 8000;

interface CallOpts {
  key: string;
  fetchImpl?: Fetch;
  timeoutMs?: number;
}

export function seventeenTrackKey(): string | null {
  return process.env.SEVENTEEN_TRACK_API_KEY?.trim() || null;
}

async function call(endpoint: string, body: unknown, opts: CallOpts): Promise<{ accepted: unknown[]; rejected: unknown[] }> {
  let res: Response;
  const timeoutMs = opts.timeoutMs ?? SEVENTEEN_TRACK_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    res = await (opts.fetchImpl ?? fetch)(`${SEVENTEEN_TRACK_BASE}/${endpoint}`, {
      method: "POST",
      headers: { "17token": opts.key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    const timedOut = controller.signal.aborted;
    throw new SeventeenTrackError(timedOut ? `17TRACK didn't answer within ${Math.round(timeoutMs / 1000)} s.` : `Couldn't reach 17TRACK (${error instanceof Error ? error.message : "network"}).`, true);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401) throw new SeventeenTrackError("17TRACK refused the API key (401).", false);
  if (res.status === 429 || res.status >= 500) throw new SeventeenTrackError(`17TRACK is busy (HTTP ${res.status}).`, true);
  if (!res.ok) throw new SeventeenTrackError(`17TRACK answered HTTP ${res.status}.`, false);
  const json = (await res.json().catch(() => null)) as { code?: number; data?: { accepted?: unknown[]; rejected?: unknown[]; errors?: Array<{ code?: number; message?: string }> } } | null;
  if (!json || typeof json.code !== "number") throw new SeventeenTrackError("17TRACK sent an unreadable answer.", true);
  if (json.code !== 0) {
    const first = json.data?.errors?.[0];
    throw new SeventeenTrackError(`17TRACK error ${first?.code ?? json.code}: ${first?.message ?? "request refused"}.`, false);
  }
  return { accepted: json.data?.accepted ?? [], rejected: json.data?.rejected ?? [] };
}

type Json = Record<string, unknown>;
const o = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function chunks<T>(items: T[], size = 40): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Register numbers. "Already registered" counts as registered (safe to retry without duplicates). */
export async function registerTrackingNumbers(items: SeventeenTrackItem[], opts: CallOpts & { tag?: (n: string) => string }): Promise<RegisterOutcome[]> {
  const out: RegisterOutcome[] = [];
  for (const batch of chunks(items)) {
    const { accepted, rejected } = await call(
      "register",
      batch.map((i) => ({ number: i.number, ...(i.carrier ? { carrier: i.carrier, auto_detection: false } : {}), ...(opts.tag ? { tag: opts.tag(i.number).slice(0, 100) } : {}) })),
      opts
    );
    for (const a of accepted) out.push({ number: String(o(a).number ?? ""), result: "registered", carrier: num(o(a).carrier), error: null });
    for (const r of rejected) {
      const err = o(o(r).error);
      const code = num(err.code);
      const number = String(o(r).number ?? "");
      if (code === ERR_ALREADY_REGISTERED) {
        out.push({ number, result: "registered", alreadyRegistered: true, carrier: num(o(r).carrier), error: null });
        continue;
      }
      const message =
        code === ERR_FORMAT_INVALID
          ? "The courier doesn't recognise this waybill format. Check the number."
          : code === ERR_CARRIER_NOT_DETECTED
            ? "The tracking service couldn't match this number to the courier."
            : code === ERR_QUOTA
              ? "Tracking quota used up. Tracking will be retried."
              : `Tracking service: ${String(err.message ?? "rejected")}`;
      out.push({ number, result: code === ERR_QUOTA ? "retry" : "failed", carrier: num(o(r).carrier), error: message.slice(0, 300) });
    }
  }
  return out;
}

/** Latest track_info per number (the refresh job; webhooks are the main path). */
export async function getTrackInfo(items: SeventeenTrackItem[], opts: CallOpts): Promise<Array<{ number: string; carrier: number | null; trackInfo: unknown }>> {
  const out: Array<{ number: string; carrier: number | null; trackInfo: unknown }> = [];
  for (const batch of chunks(items)) {
    const { accepted } = await call("gettrackinfo", batch.map((i) => ({ number: i.number, ...(i.carrier ? { carrier: i.carrier } : {}) })), opts);
    for (const a of accepted) out.push({ number: String(o(a).number ?? ""), carrier: num(o(a).carrier), trackInfo: o(a).track_info });
  }
  return out;
}

/** Stop tracking replaced numbers. "Not being tracked" counts as done. */
export async function stopTracking(items: SeventeenTrackItem[], opts: CallOpts): Promise<string[]> {
  const done: string[] = [];
  for (const batch of chunks(items)) {
    const { accepted, rejected } = await call("stoptrack", batch.map((i) => ({ number: i.number, ...(i.carrier ? { carrier: i.carrier } : {}) })), opts);
    for (const a of accepted) done.push(String(o(a).number ?? ""));
    for (const r of rejected) {
      const code = num(o(o(r).error).code);
      if (code === -18019906 || code === -18019902) done.push(String(o(r).number ?? ""));
    }
  }
  return done;
}

/**
 * Restart tracking for numbers 17TRACK may have stopped (stopped after a correction, or after 30 quiet
 * days). "Only stopped numbers" / "only once" rejections are fine: the number is already being tracked.
 */
export async function retrackNumbers(items: SeventeenTrackItem[], opts: CallOpts): Promise<string[]> {
  const restarted: string[] = [];
  for (const batch of chunks(items)) {
    const { accepted } = await call("retrack", batch.map((i) => ({ number: i.number, ...(i.carrier ? { carrier: i.carrier } : {}) })), opts);
    for (const a of accepted) restarted.push(String(o(a).number ?? ""));
  }
  return restarted;
}
