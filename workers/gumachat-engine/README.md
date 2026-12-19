# GumaChat engine

GumaKart's AI and messaging backend on Cloudflare Workers, imported from GumaChat's worker (decided 19 December 2026). The plan, the slices and what is and is not imported from GumaChat are in [docs/GUMACHAT-ENGINE-SPEC.md](../../docs/GUMACHAT-ENGINE-SPEC.md).

**Slice 1 (this):** the worker builds against `@gumakart/db`, reports its mode on `GET /`, and checks the database on `GET /health/db`. No webhooks, queue or closer yet.

- **Data:** GumaKart's database only, through the Hyperdrive binding `gumakart-db`. `src/db-context.ts` gives `getDb()` the per-request context it expects on Workers.
- **On switch:** `GUMACHAT_ENGINE` must be exactly `"1"`. Anything else leaves every route except `GET /` and `GET /health/db` answering 503.
- **Deploy:** guarded. `pnpm --filter @gumakart/gumachat-engine deploy` refuses unless `GUMACHAT_ENGINE_ALLOW_DEPLOY=1`.

```bash
pnpm --filter @gumakart/gumachat-engine typecheck
pnpm --filter @gumakart/gumachat-engine test
# local run against a test database:
#   CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgres://... pnpm --filter @gumakart/gumachat-engine dev
```
