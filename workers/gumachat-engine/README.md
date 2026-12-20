# GumaChat engine

GumaKart's AI and messaging backend on Cloudflare Workers, imported from GumaChat's worker (decided 19 December 2026). The plan, the slices and what is and is not imported from GumaChat are in [docs/GUMACHAT-ENGINE-SPEC.md](../../docs/GUMACHAT-ENGINE-SPEC.md).

**Slice 1:** the worker builds against `@gumakart/db`, reports its mode on `GET /`, and checks the database on `GET /health/db`.

**Slice 2 (this):** `/webhooks/meta` and `/webhooks/whatsapp` answer Meta's subscription check and check `X-Hub-Signature-256`, then forward the original signed body to admin's existing routes (`ADMIN_WEBHOOK_ORIGIN` + `/api/webhooks/<channel>`). Admin still saves, notifies and replies. The engine answers 200 only when admin did, else 502 so Meta retries. It does not save messages yet: admin skips messages already saved, so that would stop its replies. No queue or closer yet.

- **Secrets:** `META_APP_SECRET`, `META_VERIFY_TOKEN`, and `WHATSAPP_APP_SECRET` / `WHATSAPP_VERIFY_TOKEN` if WhatsApp uses its own Meta app: the same values as admin's.

- **Data:** GumaKart's database only, through the Hyperdrive binding `gumakart-db`. `src/db-context.ts` gives `getDb()` the per-request context it expects on Workers.
- **On switch:** `GUMACHAT_ENGINE` must be exactly `"1"`. Anything else leaves every route except `GET /` and `GET /health/db` answering 503.
- **Deploy:** guarded. `pnpm --filter @gumakart/gumachat-engine deploy` refuses unless `GUMACHAT_ENGINE_ALLOW_DEPLOY=1`.

```bash
pnpm --filter @gumakart/gumachat-engine typecheck
pnpm --filter @gumakart/gumachat-engine test
# local run against a Neon test branch (never the repo .env, which is production):
#   set ENGINE_LOCAL_DATABASE_URL in .dev.vars, then pnpm --filter @gumakart/gumachat-engine dev:local
```
