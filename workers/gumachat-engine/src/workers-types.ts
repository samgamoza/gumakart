/** The small part of Cloudflare's Workers types the engine uses (see tsconfig.json for why). */
export interface Hyperdrive {
  readonly connectionString: string;
}

/** Hono's copy of the Workers ExecutionContext, so the entry point and the app agree. */
export type { ExecutionContext } from "hono";
