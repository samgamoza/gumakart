/**
 * Prints a new private signing key for "Sign in with Guma One" (OIDC_SIGNING_KEY).
 *
 *   node_modules/.bin/tsx scripts/oidc-keygen.ts
 *
 * Store the output as a secret on the admin app (wrangler secret put OIDC_SIGNING_KEY, or the
 * Vercel env). Never commit it. Rotating it signs every other Guma app out once their current
 * tokens expire (at most an hour).
 */
import { generateOidcSigningKey } from "../packages/auth/src/oidc";

generateOidcSigningKey().then((key) => console.log(key));
