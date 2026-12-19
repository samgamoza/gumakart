import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Lets `getDb()` from @gumakart/db work in this plain Hono worker.
 *
 * On Workers, getDb() looks for OpenNext's per-request context at
 * `globalThis[Symbol.for("__cloudflare-context__")]` and reads `env.HYPERDRIVE` from it, keeping
 * one database client per request (a socket opened by one request must not be reused by another).
 * OpenNext is not used here, so this module provides the same context through AsyncLocalStorage:
 * every request, queue batch or cron run is wrapped in `withRequestContext`, and the global getter
 * returns that run's own context object.
 */
export interface RequestContext {
  env: { HYPERDRIVE?: { connectionString?: string } } & Record<string, unknown>;
  ctx?: { waitUntil(promise: Promise<unknown>): void };
}

const CONTEXT_KEY = Symbol.for("__cloudflare-context__");
const storage = new AsyncLocalStorage<RequestContext>();
let installed = false;

function install(): void {
  if (installed) return;
  Object.defineProperty(globalThis, CONTEXT_KEY, {
    configurable: true,
    get: () => storage.getStore(),
  });
  installed = true;
}

export function withRequestContext<T>(env: RequestContext["env"], ctx: RequestContext["ctx"], fn: () => T): T {
  install();
  // A fresh object per run: getDb() keys its client cache on this object's identity.
  return storage.run({ env, ctx }, fn);
}

export function currentRequestContext(): RequestContext | undefined {
  return (globalThis as Record<symbol, unknown>)[CONTEXT_KEY] as RequestContext | undefined;
}
