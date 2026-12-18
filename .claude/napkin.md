# Napkin Runbook

## Curation Rules
- Re-prioritize on every read.
- Keep recurring, high-value notes only.
- Max 10 items per category.
- Each item includes date + "Do instead".

## Execution & Validation (Highest Priority)
1. **[2026-12-18] Pushing `wip/**` deploys to production**
   Do instead: commit or push only when the user asks, and say a push goes live. Watch "Deploy Guma Kart (Cloudflare)" until verify, admin, web and platform all succeed.
2. **[2026-12-18] Every seller console menu label needs a Taglish entry**
   Do instead: when adding a tab to `apps/admin/lib/dashboard-nav.ts`, add it to `apps/admin/lib/i18n/tl.ts` too, or the i18n test fails the deploy.
3. **[2026-12-18] Admin unit tests are a fixed file list**
   Do instead: run `pnpm exec tsx --test lib/format-ph.test.ts lib/pos-offline.test.ts lib/cron-schedule.test.ts lib/code128.test.ts lib/google-oauth-state.test.ts lib/i18n.test.ts lib/auto-dispatch.test.ts` in apps/admin, and `pnpm --filter @gumakart/storefront-themes test`. New test files must be added to the package's test script.

## Shell & Command Reliability
1. **[2026-12-18] PowerShell output capture is unreliable**
   Do instead: use Bash, or redirect output to a scratchpad file with `cmd /c "... > file 2>&1"`.
2. **[2026-12-18] The repo stores LF, but some working files have CRLF**
   Do instead: convert files you edit with `sed -i 's/\r$//' <file>` before staging, so diffs don't cover the whole file.
3. **[2026-12-18] `git apply -U0` once put a block in the wrong place**
   Do instead: to stage part of a shared file, build the blob with `git hash-object -w --stdin` and stage it with `git update-index --cacheinfo`.

## Domain Behavior Guardrails
1. **[2026-12-18] A parallel Claude session builds GumaPay in this same checkout**
   Do instead: stage by explicit path only (never `git add -A`), leave GumaPay files and its `"@gumakart/gumapay"` lines in both `next.config.ts` alone, and don't apply its migrations.
2. **[2026-12-18] Seller storefront templates are the seller's brand**
   Do instead: never restyle `apps/web/components/storefront/*`; reordering or hiding sections is fine. GumaKart's own look is in `DESIGN.md` (emerald).
3. **[2026-12-18] Saving a shop "draft" also writes the live theme**
   Do instead: treat My shop edits as live changes and tell the user so.

## User Directives
1. **[2026-12-18] Never print secrets, tenant IDs or seller personal data**
   Do instead: keep test credentials in the scratchpad only, and never state them in chat.
2. **[2026-12-18] Keep the brand emerald; no fabricated reviews, counts or results**
   Do instead: label sample screens "Sample", and hedge pricing.
