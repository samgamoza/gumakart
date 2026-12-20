import { app, type EngineBindings } from "./app";
import { consumeBatch } from "./consumer";
import { withRequestContext } from "./db-context";
import type { ExecutionContext, MessageBatch } from "./workers-types";

export default {
  fetch(request: Request, env: EngineBindings, ctx: ExecutionContext): Response | Promise<Response> {
    // Every request runs in its own context so getDb() opens one client per request via Hyperdrive.
    return withRequestContext(env, ctx, () => app.fetch(request, env, ctx));
  },
  // Slice 3: buyer messages for shops on the engine. Same per-run database context as fetch.
  queue(batch: MessageBatch<unknown>, env: EngineBindings, ctx: ExecutionContext): Promise<void> {
    return withRequestContext(env, ctx, () => consumeBatch(batch));
  },
};
