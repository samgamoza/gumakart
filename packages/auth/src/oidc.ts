/**
 * "Sign in with Guma One": Guma Kart as the OpenID Connect provider for every Guma OS app
 * (GumaFlex, GumaChat, GumaPulse, ...). Authorization code flow with PKCE (S256) only.
 *
 * - The login is Guma Kart's own session cookie, so every existing sign-in method
 *   (email code, password, Google, two-step) works unchanged.
 * - Authorization codes are 60-second HS256 purpose tokens (never valid as a session) and
 *   single use through consumed_tokens.
 * - Access and ID tokens are ES256, verifiable by any app from the JWKS. Access tokens carry
 *   the user's session version, so "sign out everywhere", a password change or a suspension
 *   also cuts off the other apps at their next userinfo call.
 * - Clients are configured, not self-registered (OIDC_CLIENTS): every one is first-party,
 *   so there is no consent screen.
 *
 * Everything here is pure or takes its database calls as arguments, so the whole protocol is
 * unit tested without a database. The admin app's /oauth/* routes are thin wrappers.
 */
import { SignJWT, jwtVerify, type JWK } from "jose";
import { z } from "zod";
import { getAuthSecret } from "./session";
import type { SessionUser } from "./types";

export const OIDC_CODE_TTL_SECONDS = 60;
export const OIDC_TOKEN_TTL_SECONDS = 60 * 60;
export const OIDC_SCOPES = ["openid", "profile", "email"] as const;
export const OIDC_CODE_PURPOSE = "oidc_code";
const SIGNING_ALG = "ES256";

export type OidcScope = (typeof OIDC_SCOPES)[number];

// ============================================================================
// CLIENTS (OIDC_CLIENTS)
// ============================================================================

export interface OidcClient {
  clientId: string;
  name: string;
  redirectUris: string[];
  /** public = browser or mobile app (PKCE only); confidential = a server that holds a secret. */
  type: "public" | "confidential";
  /** sha256 hex of the client secret, for confidential clients. The secret itself is never stored. */
  secretSha256?: string;
}

/** https everywhere; http only for a local dev machine; never a fragment. */
export function isAllowedRedirectUri(uri: string): boolean {
  try {
    const url = new URL(uri);
    if (url.hash) return false;
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  } catch {
    return false;
  }
}

const ClientSchema = z
  .object({
    client_id: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,63}$/, "client_id: lowercase letters, digits, . _ -"),
    name: z.string().trim().min(1).max(80),
    redirect_uris: z.array(z.string()).min(1).max(20),
    type: z.enum(["public", "confidential"]).default("public"),
    client_secret_sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  })
  .refine((c) => c.redirect_uris.every(isAllowedRedirectUri), {
    message: "redirect_uris must be https (http only for localhost) and have no #fragment",
  })
  .refine((c) => c.type === "public" || c.client_secret_sha256 !== undefined, {
    message: "a confidential client needs client_secret_sha256",
  });

/** Used only when OIDC_CLIENTS is unset on a development machine. */
export const DEV_DEFAULT_CLIENTS: readonly OidcClient[] = [
  { clientId: "gumaads-dev", name: "GumaFlex (local)", redirectUris: ["http://localhost:5173/auth/callback"], type: "public" },
];

/**
 * Parses OIDC_CLIENTS (a JSON array). Fails closed: a malformed value throws rather than
 * silently registering fewer, or different, clients.
 */
export function parseOidcClients(raw: string | undefined, isDevelopment: boolean): OidcClient[] {
  if (!raw || !raw.trim()) return isDevelopment ? DEV_DEFAULT_CLIENTS.map((c) => ({ ...c, redirectUris: [...c.redirectUris] })) : [];
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error("OIDC_CLIENTS is not valid JSON");
  }
  const parsed = z.array(ClientSchema).max(50).safeParse(json);
  if (!parsed.success) {
    throw new Error(`OIDC_CLIENTS is invalid: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
  }
  const ids = new Set<string>();
  return parsed.data.map((c) => {
    if (ids.has(c.client_id)) throw new Error(`OIDC_CLIENTS lists ${c.client_id} twice`);
    ids.add(c.client_id);
    return {
      clientId: c.client_id,
      name: c.name,
      redirectUris: c.redirect_uris,
      type: c.type,
      ...(c.client_secret_sha256 ? { secretSha256: c.client_secret_sha256 } : {}),
    };
  });
}

export function loadOidcClients(): OidcClient[] {
  return parseOidcClients(process.env.OIDC_CLIENTS, process.env.NODE_ENV === "development");
}

/** Browser origins allowed to call the token and userinfo endpoints (CORS). */
export function clientOrigins(clients: readonly OidcClient[]): Set<string> {
  const origins = new Set<string>();
  for (const client of clients) for (const uri of client.redirectUris) origins.add(new URL(uri).origin);
  return origins;
}

// ============================================================================
// ISSUER + SIGNING KEY
// ============================================================================

/**
 * The issuer every token names. Set OIDC_ISSUER in production (for example https://id.guma.one);
 * on a dev machine it falls back to the request's origin.
 */
export function getOidcIssuer(requestUrl?: string): string {
  const configured = process.env.OIDC_ISSUER?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (process.env.NODE_ENV !== "production" && requestUrl) return new URL(requestUrl).origin;
  throw new Error("OIDC_ISSUER is not set. Set it to the public URL of Guma One sign-in, e.g. https://id.guma.one");
}

// The key type of whichever Web Crypto this runs on (Workers, Node, a browser test): named
// from the API itself, because the global type name differs between those typings.
type EcKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
type Bytes = Parameters<typeof crypto.subtle.sign>[2];

interface SigningKey {
  kid: string;
  privateKey: EcKey;
  publicKey: EcKey;
  publicJwk: JWK;
}

/*
 * ES256 is done with Web Crypto directly, not through jose. On Cloudflare Workers the bundle
 * gets jose's Node build, whose ECDSA signing hands a Node KeyObject to crypto.sign in a form
 * the Workers runtime rejects ("options.key ... Received an instance of PrivateKeyObject").
 * crypto.subtle is the same on Workers and Node, and its ECDSA signature is already the
 * raw r||s form a JWT carries. The HS256 code tokens below still use jose.
 */
const ECDSA_P256 = { name: "ECDSA", namedCurve: "P-256" } as const;
const ECDSA_SHA256 = { name: "ECDSA", hash: "SHA-256" } as const;
const utf8 = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(text: string): Uint8Array {
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const b64urlJson = (value: unknown) => b64url(utf8.encode(JSON.stringify(value)));

function importEcKey(jwk: JWK, usage: "sign" | "verify"): Promise<EcKey> {
  const material = { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, ...(usage === "sign" ? { d: jwk.d } : {}) };
  return crypto.subtle.importKey("jwk", material, ECDSA_P256, false, [usage]);
}

async function signEs256(header: Record<string, unknown>, payload: Record<string, unknown>, key: EcKey): Promise<string> {
  const signingInput = `${b64urlJson(header)}.${b64urlJson(payload)}`;
  const signature = await crypto.subtle.sign(ECDSA_SHA256, key, utf8.encode(signingInput) as Bytes);
  return `${signingInput}.${b64url(new Uint8Array(signature))}`;
}

/** The claims of an ES256 token signed by `key`, or null. Checks signature, typ, issuer and expiry. */
async function verifyEs256(token: string, key: EcKey, expect: { issuer: string; typ: string }): Promise<Record<string, unknown> | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, sig] = parts as [string, string, string];
  let header: Record<string, unknown>, payload: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlDecode(h))) as Record<string, unknown>;
    if (header.alg !== SIGNING_ALG || header.typ !== expect.typ) return null;
    if (!(await crypto.subtle.verify(ECDSA_SHA256, key, b64urlDecode(sig) as Bytes, utf8.encode(`${h}.${p}`) as Bytes))) return null;
    payload = JSON.parse(new TextDecoder().decode(b64urlDecode(p))) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (payload.iss !== expect.issuer) return null;
  if (typeof payload.exp !== "number" || payload.exp <= Math.floor(Date.now() / 1000)) return null;
  return payload;
}

// Key material for this process, not request state: loaded once, reused by every request.
let signingKeyPromise: Promise<SigningKey> | null = null;

async function loadSigningKey(): Promise<SigningKey> {
  const raw = process.env.OIDC_SIGNING_KEY?.trim();
  if (raw) {
    let jwk: JWK;
    try {
      jwk = JSON.parse(raw) as JWK;
    } catch {
      throw new Error("OIDC_SIGNING_KEY is not valid JSON (expected a private EC P-256 JWK)");
    }
    if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d || !jwk.x || !jwk.y || !jwk.kid) {
      throw new Error("OIDC_SIGNING_KEY must be a private EC P-256 JWK with a kid (run scripts/oidc-keygen.ts)");
    }
    const publicJwk: JWK = { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, kid: jwk.kid, alg: SIGNING_ALG, use: "sig" };
    return {
      kid: jwk.kid,
      privateKey: await importEcKey(jwk, "sign"),
      publicKey: await importEcKey(jwk, "verify"),
      publicJwk,
    };
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("OIDC_SIGNING_KEY is not set. Generate one with scripts/oidc-keygen.ts and store it as a secret.");
  }
  // Dev only: an ephemeral key, shared through globalThis because `next dev` bundles each route
  // separately (module state is per route, so the token route and userinfo would otherwise sign
  // and verify with different keys). Tokens stop verifying when the process restarts.
  const shared = globalThis as typeof globalThis & { __gumaOidcDevKey?: Promise<SigningKey> };
  shared.__gumaOidcDevKey ??= (async () => {
    const { privateKey, publicKey } = (await crypto.subtle.generateKey(ECDSA_P256, true, ["sign", "verify"])) as { privateKey: EcKey; publicKey: EcKey };
    const kid = `dev-${crypto.randomUUID().slice(0, 8)}`;
    const exported = await crypto.subtle.exportKey("jwk", publicKey);
    console.warn("[oidc] OIDC_SIGNING_KEY is not set; using a temporary dev key.");
    return { kid, privateKey, publicKey, publicJwk: { kty: "EC", crv: "P-256", x: exported.x, y: exported.y, kid, alg: SIGNING_ALG, use: "sig" } };
  })();
  return shared.__gumaOidcDevKey;
}

function getSigningKey(): Promise<SigningKey> {
  if (!signingKeyPromise) {
    signingKeyPromise = loadSigningKey().catch((error: unknown) => {
      signingKeyPromise = null; // a fixed config is picked up on the next request
      throw error;
    });
  }
  return signingKeyPromise;
}

/** Tests only: forget the cached key after changing OIDC_SIGNING_KEY. */
export function resetOidcSigningKeyForTests(): void {
  signingKeyPromise = null;
}

export async function getJwks(): Promise<{ keys: JWK[] }> {
  const key = await getSigningKey();
  return { keys: [key.publicJwk] };
}

/** A new private signing key as a JWK JSON string, for OIDC_SIGNING_KEY. */
export async function generateOidcSigningKey(): Promise<string> {
  const { privateKey } = (await crypto.subtle.generateKey(ECDSA_P256, true, ["sign", "verify"])) as { privateKey: EcKey; publicKey: EcKey };
  const jwk = await crypto.subtle.exportKey("jwk", privateKey);
  const kid = `gk-${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}`;
  return JSON.stringify({ kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d, kid, alg: SIGNING_ALG, use: "sig" });
}

// ============================================================================
// DISCOVERY
// ============================================================================

export function discoveryDocument(issuer: string) {
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    userinfo_endpoint: `${issuer}/oauth/userinfo`,
    jwks_uri: `${issuer}/oauth/jwks`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: [SIGNING_ALG],
    scopes_supported: [...OIDC_SCOPES],
    token_endpoint_auth_methods_supported: ["none", "client_secret_basic", "client_secret_post"],
    code_challenge_methods_supported: ["S256"],
    claims_supported: [
      "sub", "iss", "aud", "exp", "iat", "auth_time", "nonce",
      "name", "email", "email_verified",
      "guma_role", "guma_shop_role", "guma_tenant_id", "guma_tenant_slug", "guma_tenant_name",
    ],
    authorization_response_iss_parameter_supported: true,
  };
}

// ============================================================================
// WHO MAY SIGN IN TO OTHER APPS
// ============================================================================

export type SsoEligibility = { ok: true } | { ok: false; reason: string };

/**
 * Sellers and their shop staff only. Ops in Support access and agency partners act inside
 * someone else's shop, so their sessions never carry over to another app.
 */
export function ssoEligibility(
  user: Pick<SessionUser, "role" | "tenantId" | "emailVerified" | "supportAccess" | "partnerAccess">
): SsoEligibility {
  if (user.supportAccess) return { ok: false, reason: "Support access sessions can't sign in to other Guma apps." };
  if (user.partnerAccess) return { ok: false, reason: "Partner sessions can't sign in to other Guma apps. Use your own shop account." };
  if (user.role !== "seller_owner" && user.role !== "seller_staff") {
    return { ok: false, reason: "Sign in with a seller account to use other Guma apps." };
  }
  if (!user.tenantId) return { ok: false, reason: "Finish setting up your shop first." };
  if (!user.emailVerified) return { ok: false, reason: "Confirm your email first." };
  return { ok: true };
}

// ============================================================================
// AUTHORIZE REQUEST
// ============================================================================

export interface AuthorizeRequest {
  client: OidcClient;
  redirectUri: string;
  scopes: OidcScope[];
  state: string | null;
  nonce: string | null;
  codeChallenge: string;
  /** Only "none" changes behaviour: no session means login_required instead of the login page. */
  prompt: string | null;
}

export type AuthorizeValidation =
  | { ok: true; request: AuthorizeRequest }
  /** Client or redirect URI can't be trusted: show the error, never redirect. */
  | { ok: false; redirectable: false; error: string; description: string }
  | { ok: false; redirectable: true; redirectUri: string; state: string | null; error: string; description: string };

const SINGLE_VALUED = ["client_id", "redirect_uri", "response_type", "scope", "state", "nonce", "code_challenge", "code_challenge_method", "prompt"];

export function validateAuthorizeRequest(params: URLSearchParams, clients: readonly OidcClient[]): AuthorizeValidation {
  const clientId = params.get("client_id");
  const redirectUri = params.get("redirect_uri");
  if (params.getAll("client_id").length > 1 || params.getAll("redirect_uri").length > 1) {
    return { ok: false, redirectable: false, error: "invalid_request", description: "client_id and redirect_uri may appear only once." };
  }
  const client = clientId ? clients.find((c) => c.clientId === clientId) : undefined;
  if (!client) {
    return { ok: false, redirectable: false, error: "unauthorized_client", description: "This app is not registered with Guma One sign-in." };
  }
  // Exact string match: no prefix, wildcard or normalisation.
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
    return { ok: false, redirectable: false, error: "invalid_request", description: "The redirect address is not registered for this app." };
  }

  const state = params.get("state");
  const fail = (error: string, description: string): AuthorizeValidation => ({
    ok: false, redirectable: true, redirectUri, state: state && state.length <= 512 ? state : null, error, description,
  });

  const repeated = SINGLE_VALUED.find((name) => params.getAll(name).length > 1);
  if (repeated) return fail("invalid_request", `${repeated} may appear only once.`);
  if (params.has("request") || params.has("request_uri")) {
    return fail("request_not_supported", "Request objects are not supported.");
  }
  if (state && state.length > 512) return fail("invalid_request", "state is too long.");
  if (params.get("response_type") !== "code") {
    return fail("unsupported_response_type", "Only response_type=code is supported.");
  }

  const requested = (params.get("scope") ?? "").split(" ").filter(Boolean);
  if (!requested.includes("openid")) return fail("invalid_scope", "scope must include openid.");
  // Unknown scopes are ignored, as OpenID Connect allows.
  const scopes = OIDC_SCOPES.filter((s) => requested.includes(s));

  const codeChallenge = params.get("code_challenge");
  if (params.get("code_challenge_method") !== "S256" || !codeChallenge || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) {
    return fail("invalid_request", "PKCE is required: send code_challenge with code_challenge_method=S256.");
  }

  const nonce = params.get("nonce");
  if (nonce && nonce.length > 256) return fail("invalid_request", "nonce is too long.");

  return {
    ok: true,
    request: { client, redirectUri, scopes, state, nonce, codeChallenge, prompt: params.get("prompt") },
  };
}

/** The redirect back to the app: keeps any query the registered URI has, adds iss (RFC 9207). */
export function redirectWithParams(redirectUri: string, issuer: string, params: Record<string, string | null>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) if (value !== null) url.searchParams.set(key, value);
  url.searchParams.set("iss", issuer);
  return url.toString();
}

// ============================================================================
// AUTHORIZATION CODE + PKCE
// ============================================================================

export interface AuthorizationCodeClaims {
  sub: string;
  sessionVersion: number;
  clientId: string;
  redirectUri: string;
  scopes: OidcScope[];
  codeChallenge: string;
  nonce: string | null;
  authTime: number;
  jti: string;
  expiresAt: Date;
}

export async function createAuthorizationCode(input: {
  issuer: string;
  userId: string;
  sessionVersion: number;
  authTime: number;
  request: AuthorizeRequest;
}): Promise<string> {
  return new SignJWT({
    purpose: OIDC_CODE_PURPOSE,
    cid: input.request.client.clientId,
    ruri: input.request.redirectUri,
    scp: input.request.scopes.join(" "),
    cc: input.request.codeChallenge,
    ...(input.request.nonce ? { nonce: input.request.nonce } : {}),
    sv: input.sessionVersion,
    at: input.authTime,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(input.userId)
    .setAudience(input.issuer)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime(`${OIDC_CODE_TTL_SECONDS}s`)
    .sign(getAuthSecret());
}

export async function verifyAuthorizationCode(code: string, issuer: string): Promise<AuthorizationCodeClaims | null> {
  try {
    const { payload } = await jwtVerify(code, getAuthSecret(), { algorithms: ["HS256"], audience: issuer });
    if (payload.purpose !== OIDC_CODE_PURPOSE) return null;
    const { sub, jti, exp, cid, ruri, scp, cc, sv, at, nonce } = payload;
    if (
      typeof sub !== "string" || typeof jti !== "string" || typeof exp !== "number" ||
      typeof cid !== "string" || typeof ruri !== "string" || typeof scp !== "string" ||
      typeof cc !== "string" || typeof sv !== "number" || typeof at !== "number"
    ) {
      return null;
    }
    return {
      sub,
      sessionVersion: sv,
      clientId: cid,
      redirectUri: ruri,
      scopes: OIDC_SCOPES.filter((s) => scp.split(" ").includes(s)),
      codeChallenge: cc,
      nonce: typeof nonce === "string" ? nonce : null,
      authTime: at,
      jti,
      expiresAt: new Date(exp * 1000),
    };
  } catch {
    return null;
  }
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return diff === 0;
}

export async function pkceChallengeFor(verifier: string): Promise<string> {
  return base64url(await sha256(verifier));
}

/** RFC 7636: 43-128 unreserved characters, S256 only. */
export async function verifyPkce(verifier: string, challenge: string): Promise<boolean> {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  return constantTimeEqual(await pkceChallengeFor(verifier), challenge);
}

async function sha256Hex(text: string): Promise<string> {
  return Array.from(await sha256(text), (b) => b.toString(16).padStart(2, "0")).join("");
}

// ============================================================================
// TOKENS + CLAIMS
// ============================================================================

/** What other Guma apps learn about the user, by scope. */
export function userClaims(user: SessionUser, scopes: readonly OidcScope[]): Record<string, unknown> {
  const claims: Record<string, unknown> = { sub: user.userId };
  if (scopes.includes("profile")) {
    claims.name = user.displayName;
    claims.guma_role = user.role;
    claims.guma_shop_role = user.role === "seller_owner" ? "owner" : user.staffRole ?? null;
    claims.guma_tenant_id = user.tenantId;
    claims.guma_tenant_slug = user.tenantSlug;
    claims.guma_tenant_name = user.tenantName;
  }
  if (scopes.includes("email")) {
    claims.email = user.email;
    claims.email_verified = user.emailVerified;
  }
  return claims;
}

export interface TokenResponse {
  access_token: string;
  id_token: string;
  token_type: "Bearer";
  expires_in: number;
  scope: string;
}

export async function issueTokens(input: {
  issuer: string;
  clientId: string;
  user: SessionUser;
  scopes: readonly OidcScope[];
  nonce: string | null;
  authTime: number;
}): Promise<TokenResponse> {
  const key = await getSigningKey();
  const scope = input.scopes.join(" ");

  const iat = Math.floor(Date.now() / 1000);
  const registered = { iss: input.issuer, sub: input.user.userId, aud: input.clientId, iat, exp: iat + OIDC_TOKEN_TTL_SECONDS };

  const accessToken = await signEs256(
    { alg: SIGNING_ALG, kid: key.kid, typ: "at+jwt" },
    { client_id: input.clientId, scope, sv: input.user.sessionVersion, ...registered, jti: crypto.randomUUID() },
    key.privateKey
  );

  const idToken = await signEs256(
    { alg: SIGNING_ALG, kid: key.kid, typ: "JWT" },
    { ...userClaims(input.user, input.scopes), auth_time: input.authTime, ...(input.nonce ? { nonce: input.nonce } : {}), ...registered },
    key.privateKey
  );

  return { access_token: accessToken, id_token: idToken, token_type: "Bearer", expires_in: OIDC_TOKEN_TTL_SECONDS, scope };
}

export interface AccessTokenClaims {
  sub: string;
  clientId: string;
  scopes: OidcScope[];
  sessionVersion: number;
}

export async function verifyAccessToken(token: string, issuer: string): Promise<AccessTokenClaims | null> {
  try {
    const key = await getSigningKey();
    const payload = await verifyEs256(token, key.publicKey, { issuer, typ: "at+jwt" });
    if (!payload) return null;
    if (typeof payload.sub !== "string" || typeof payload.client_id !== "string" || typeof payload.sv !== "number") return null;
    const scope = typeof payload.scope === "string" ? payload.scope : "";
    return {
      sub: payload.sub,
      clientId: payload.client_id,
      scopes: OIDC_SCOPES.filter((s) => scope.split(" ").includes(s)),
      sessionVersion: payload.sv,
    };
  } catch {
    return null;
  }
}

// ============================================================================
// TOKEN AND USERINFO ENDPOINTS (database calls injected)
// ============================================================================

export interface OidcDeps {
  /** consumeTokenOnce from @gumakart/db: true the first time a jti is seen. */
  consumeOnce(jti: string, purpose: string, expiresAt: Date): Promise<boolean>;
  /** The user as a session would see them now, or null. */
  loadUser(userId: string): Promise<SessionUser | null>;
  /** isSessionCurrent: false after "sign out everywhere", a password change or a suspension. */
  isCurrent(userId: string, sessionVersion: number): Promise<boolean>;
}

export interface EndpointResult {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

const oauthError = (status: number, error: string, description: string, headers?: Record<string, string>): EndpointResult => ({
  status,
  body: { error, error_description: description },
  ...(headers ? { headers } : {}),
});

function readBasicAuth(header: string | null): { id: string; secret: string } | null {
  if (!header?.startsWith("Basic ")) return null;
  try {
    const decoded = atob(header.slice(6).trim());
    const at = decoded.indexOf(":");
    if (at < 1) return null;
    return { id: decodeURIComponent(decoded.slice(0, at)), secret: decodeURIComponent(decoded.slice(at + 1)) };
  } catch {
    return null;
  }
}

export async function handleTokenRequest(input: {
  form: URLSearchParams;
  authorization: string | null;
  issuer: string;
  clients: readonly OidcClient[];
  deps: OidcDeps;
}): Promise<EndpointResult> {
  const { form, issuer, clients, deps } = input;
  if (form.get("grant_type") !== "authorization_code") {
    return oauthError(400, "unsupported_grant_type", "Only grant_type=authorization_code is supported.");
  }

  // Client authentication: Basic header, form secret, or none (public clients, PKCE).
  const basic = readBasicAuth(input.authorization);
  const clientId = basic?.id ?? form.get("client_id");
  const client = clientId ? clients.find((c) => c.clientId === clientId) : undefined;
  if (!client) return oauthError(401, "invalid_client", "Unknown client.");
  if (basic && form.get("client_id") && form.get("client_id") !== basic.id) {
    return oauthError(400, "invalid_request", "client_id does not match the Authorization header.");
  }
  if (client.type === "confidential") {
    const secret = basic?.secret ?? form.get("client_secret");
    if (!secret || !client.secretSha256 || !constantTimeEqual(await sha256Hex(secret), client.secretSha256)) {
      return oauthError(401, "invalid_client", "Client authentication failed.");
    }
  }

  const rawCode = form.get("code");
  const verifier = form.get("code_verifier");
  if (!rawCode || !verifier) return oauthError(400, "invalid_request", "code and code_verifier are required.");

  const code = await verifyAuthorizationCode(rawCode, issuer);
  if (!code) return oauthError(400, "invalid_grant", "The code is invalid or expired.");
  if (code.clientId !== client.clientId || code.redirectUri !== form.get("redirect_uri")) {
    return oauthError(400, "invalid_grant", "The code was issued to a different app or redirect address.");
  }
  if (!(await verifyPkce(verifier, code.codeChallenge))) {
    return oauthError(400, "invalid_grant", "code_verifier does not match the code challenge.");
  }
  // Single use, checked last so a malformed retry doesn't burn a good code.
  if (!(await deps.consumeOnce(code.jti, OIDC_CODE_PURPOSE, code.expiresAt))) {
    return oauthError(400, "invalid_grant", "The code was already used.");
  }

  if (!(await deps.isCurrent(code.sub, code.sessionVersion))) {
    return oauthError(400, "invalid_grant", "This sign-in is no longer valid.");
  }
  const user = await deps.loadUser(code.sub);
  if (!user || !ssoEligibility(user).ok) {
    return oauthError(400, "invalid_grant", "This account can't sign in to other Guma apps.");
  }

  const tokens = await issueTokens({
    issuer, clientId: client.clientId, user, scopes: code.scopes, nonce: code.nonce, authTime: code.authTime,
  });
  return { status: 200, body: { ...tokens } };
}

export async function handleUserinfoRequest(input: {
  authorization: string | null;
  issuer: string;
  deps: Pick<OidcDeps, "loadUser" | "isCurrent">;
}): Promise<EndpointResult> {
  const invalid = (description: string) =>
    oauthError(401, "invalid_token", description, {
      "WWW-Authenticate": `Bearer error="invalid_token", error_description="${description}"`,
    });

  const token = input.authorization?.startsWith("Bearer ") ? input.authorization.slice(7).trim() : null;
  if (!token) {
    return { status: 401, body: { error: "invalid_request", error_description: "Send the access token as a Bearer token." }, headers: { "WWW-Authenticate": "Bearer" } };
  }
  const claims = await verifyAccessToken(token, input.issuer);
  if (!claims) return invalid("The access token is invalid or expired.");
  if (!(await input.deps.isCurrent(claims.sub, claims.sessionVersion))) return invalid("This sign-in is no longer valid.");
  const user = await input.deps.loadUser(claims.sub);
  if (!user || !ssoEligibility(user).ok) return invalid("This account can't sign in to other Guma apps.");
  return { status: 200, body: userClaims(user, claims.scopes) };
}
