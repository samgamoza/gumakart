import { app, type EngineBindings } from "./app";
import { withRequestContext } from "./db-context";
import type { ExecutionContext } from "./workers-types";

export default {
  fetch(request: Request, env: EngineBindings, ctx: ExecutionContext): Response | Promise<Response> {
    // Every request runs in its own context so getDb() opens one client per request via Hyperdrive.
    return withRequestContext(env, ctx, () => app.fetch(request, env, ctx));
  },
};
