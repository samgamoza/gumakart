# Sign in with Guma One

Guma Kart's admin app is the OpenID Connect provider for every Guma OS app: one Guma One
account signs a merchant in to Guma Kart, GumaFlex, GumaChat, GumaPulse and the apps that follow.
BayanGo and Veyron POS keep their own backends, and can use the same login as clients later.

Status: built and tested end to end on 15 December 2026, locally against a Neon test project
(`cold-firefly-34357296`): GumaFlex → Guma Kart login → code → tokens → userinfo → GumaFlex'
own API, plus the already-signed-in path, single-use codes and "sign out everywhere"
revocation.

Live since 16 December 2026 on `https://admin.guma.one`: `OIDC_ISSUER` and `OIDC_SIGNING_KEY`
are stored as secrets on the `gumakart-admin` Worker only (key id `gk-2026-12-16-55c5b09b`; the
private key exists nowhere else, so replacing it means generating a new one). `OIDC_CLIENTS`
(also a secret there) registers one app, `gumaads`, named "GumaFlex", with three callbacks:
`https://gumaflex.vercel.app/auth/callback` (the live address since 1 January 2027) and the
older `https://gumaads.vercel.app/auth/callback` and
`https://guma-ai-studio.vercel.app/auth/callback`. GumaFlex signs in with Guma One since
16 December 2026; its demo sign-in is off in production.

GumaFlex was called GumaAds until 1 January 2027. Its GitHub repository, Vercel project and
live address are now `gumaflex`. The client id and the module id are still `gumaads`. The two
older addresses stay registered on purpose: sellers' saved projects live in the browser under
the address they were made at, so the old addresses must keep working and must not redirect.

## How it works

1. An app sends the browser to `/oauth/authorize` with its client id, redirect URI and a PKCE
   challenge.
2. Already signed in to Guma Kart: straight back to the app with a code. Not signed in: Guma
   Kart's own login page (email and password, Google, two-step), which returns to step 1.
3. The app swaps the code at `/oauth/token` for an ID token (who the user is) and an access
   token (one hour).
4. The app's server checks the access token at `/oauth/userinfo`, or verifies it locally
   against `/oauth/jwks`.

| Endpoint | Purpose |
| --- | --- |
| `/.well-known/openid-configuration` | Discovery: every other address, read by the apps |
| `/oauth/authorize` | Starts sign-in; uses the Guma Kart session cookie |
| `/oauth/token` | Code + PKCE verifier (and secret, for server apps) → tokens |
| `/oauth/userinfo` | The user's claims for a valid access token |
| `/oauth/jwks` | Public signing keys |

Code: `packages/auth/src/oidc.ts` (protocol, unit tested in `oidc.test.ts`),
`apps/admin/app/oauth/*` and `apps/admin/app/.well-known/openid-configuration` (routes),
`apps/admin/lib/oidc-http.ts` (CORS, headers, database wiring). No new tables: codes are made
single use in `consumed_tokens`.

## Production setup (admin app)

1. Generate the signing key and store it as a secret, never in git:

   ```
   node_modules/.bin/tsx scripts/oidc-keygen.ts
   ```

   Set it as `OIDC_SIGNING_KEY` (`wrangler secret put OIDC_SIGNING_KEY` on Cloudflare, or the
   Vercel env).
2. Set `OIDC_ISSUER=https://admin.guma.one`.
3. Register the apps in `OIDC_CLIENTS` (JSON array):

   ```json
   [
     { "client_id": "gumaads", "name": "GumaFlex", "redirect_uris": ["https://<gumaflex host>/auth/callback"] }
   ]
   ```

The admin app refuses to start sign-in if `OIDC_CLIENTS` is malformed, and refuses to sign
tokens in production without `OIDC_SIGNING_KEY` and `OIDC_ISSUER`.

### Connecting GumaFlex

Set on the GumaFlex Vercel project, then redeploy:

```
VITE_GUMA_SSO_ISSUER=https://admin.guma.one
VITE_GUMA_SSO_CLIENT_ID=gumaads
GUMA_SSO_ISSUER=https://admin.guma.one
```

The redirect URI registered in `OIDC_CLIENTS` must be exactly `<GumaFlex origin>/auth/callback`.
Once set, GumaFlex' demo sign-in disappears and every `/api` call needs a Guma One token.

### Adding another app

- A browser or mobile app: `"type": "public"` (the default). PKCE protects the code.
- A server that can keep a secret: `"type": "confidential"` plus `"client_secret_sha256"`, the
  sha256 hex of a random secret. Give the app the secret; store only the hash here.
- Redirect URIs match exactly: https only, http only for `localhost`, no `#fragment`.

## What an app receives

| Scope | Claims |
| --- | --- |
| `openid` | `sub` (the Guma One user id) |
| `profile` | `name`, `guma_role`, `guma_shop_role` (`owner`, `manager`, `staff`, `cashier`), `guma_tenant_id`, `guma_tenant_slug`, `guma_tenant_name` |
| `email` | `email`, `email_verified` |

Use `guma_tenant_id` as the shop key: a GumaFlex workspace, for example, should map to it.

## Security properties

- **Who can sign in to other apps:** sellers and shop staff with a confirmed email and a shop.
  Support access sessions, agency partners and platform admins can't.
- **Codes:** 60 seconds, single use, bound to the app, its redirect URI and the PKCE challenge
  (S256 only). They are purpose tokens, so they never work as a Guma Kart session.
- **Revocation:** tokens carry the user's session version. "Sign out everywhere", a password
  change or a suspension makes `/oauth/userinfo` refuse them at once; locally verified tokens
  stop working within the hour.
- **Errors are never sent to an unregistered address:** an unknown app or redirect URI gets an
  error page, not a redirect.
- **CORS:** only the origins of registered redirect URIs may call the token and userinfo
  endpoints, and never with cookies. Discovery and keys are public.
- The redirect back carries `iss` (RFC 9207), and codes and tokens are sent `no-store`.

## Not built yet

- **Refresh tokens.** Apps sign in again after an hour. GumaFlex doesn't use refresh tokens.
- **Consent screens.** Every client is a first-party Guma app.
- **`prompt=login`** (forced re-login) is ignored; `prompt=none` is supported.
- **Brand-new Google accounts** set up their shop first and land in Guma Kart; they then sign in
  to the other app again. Returning Google users go straight back.
- **One signing key at a time.** Rotating it means apps sign in again once their tokens expire.
- **A separate address such as `id.guma.one`.** Guma Kart's session cookie is host-only on
  `admin.guma.one`, so a different issuer host would not see an existing Guma Kart login.
  Moving later changes `iss`, and every app's settings change with it.
