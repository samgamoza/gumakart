import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { decodeJwt, decodeProtectedHeader } from "jose";

process.env.AUTH_SECRET = "test-only-auth-secret-at-least-32-characters";

const oidc = await import("./oidc");
const {
  createAuthorizationCode,
  discoveryDocument,
  generateOidcSigningKey,
  getJwks,
  handleTokenRequest,
  handleUserinfoRequest,
  isAllowedRedirectUri,
  parseOidcClients,
  pkceChallengeFor,
  redirectWithParams,
  resetOidcSigningKeyForTests,
  ssoEligibility,
  validateAuthorizeRequest,
  verifyAuthorizationCode,
  verifyPkce,
} = oidc;
type OidcClient = import("./oidc").OidcClient;
type OidcDeps = import("./oidc").OidcDeps;
type SessionUser = import("./types").SessionUser;

const ISSUER = "https://id.guma.one";
const ADS: OidcClient = { clientId: "gumaads", name: "GumaFlex", redirectUris: ["https://ads.guma.one/auth/callback"], type: "public" };
const SECRET = "s3cret-for-a-server-client";
const VERIFIER = "a".repeat(20) + "B".repeat(20) + "-._~123";

const seller: SessionUser = {
  userId: "user-1",
  email: "maria@example.com",
  role: "seller_owner",
  staffRole: null,
  tenantId: "tenant-1",
  tenantSlug: "kapampangan-cravings",
  tenantName: "Kapampangan Cravings",
  displayName: "Maria Santos",
  emailVerified: true,
  needsShopSetup: false,
  sessionVersion: 3,
};

async function sha256Hex(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

let SERVER: OidcClient;
before(async () => {
  process.env.OIDC_SIGNING_KEY = await generateOidcSigningKey();
  resetOidcSigningKeyForTests();
  SERVER = { clientId: "gumachat", name: "GumaChat", redirectUris: ["https://chat.guma.one/cb"], type: "confidential", secretSha256: await sha256Hex(SECRET) };
});

function authorizeParams(overrides: Record<string, string | null> = {}, challenge = "x".repeat(43)): URLSearchParams {
  const base: Record<string, string | null> = {
    response_type: "code",
    client_id: ADS.clientId,
    redirect_uri: ADS.redirectUris[0]!,
    scope: "openid profile email",
    state: "st-1",
    nonce: "n-1",
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...overrides,
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(base)) if (v !== null) params.set(k, v);
  return params;
}

function deps(overrides: Partial<OidcDeps> = {}): OidcDeps & { consumed: Set<string> } {
  const consumed = new Set<string>();
  return {
    consumed,
    consumeOnce: async (jti) => (consumed.has(jti) ? false : (consumed.add(jti), true)),
    loadUser: async (id) => (id === seller.userId ? seller : null),
    isCurrent: async (id, sv) => id === seller.userId && sv === seller.sessionVersion,
    ...overrides,
  };
}

async function codeFor(client: OidcClient, user = seller) {
  const challenge = await pkceChallengeFor(VERIFIER);
  const result = validateAuthorizeRequest(
    authorizeParams({ client_id: client.clientId, redirect_uri: client.redirectUris[0]! }, challenge),
    [ADS, SERVER]
  );
  assert.ok(result.ok);
  return createAuthorizationCode({ issuer: ISSUER, userId: user.userId, sessionVersion: user.sessionVersion, authTime: 1_700_000_000, request: result.request });
}

function tokenForm(code: string, client = ADS, extra: Record<string, string> = {}) {
  return new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: client.redirectUris[0]!,
    client_id: client.clientId,
    code_verifier: VERIFIER,
    ...extra,
  });
}

describe("OIDC client config", () => {
  it("parses a valid OIDC_CLIENTS value", () => {
    const clients = parseOidcClients(
      JSON.stringify([{ client_id: "gumaads", name: "GumaFlex", redirect_uris: ["https://ads.guma.one/auth/callback"] }]),
      false
    );
    assert.deepEqual(clients, [{ clientId: "gumaads", name: "GumaFlex", redirectUris: ["https://ads.guma.one/auth/callback"], type: "public" }]);
  });

  it("fails closed on bad JSON, http redirects, duplicates and secretless servers", () => {
    assert.throws(() => parseOidcClients("{nope", false), /not valid JSON/);
    assert.throws(() => parseOidcClients(JSON.stringify([{ client_id: "x1", name: "X", redirect_uris: ["http://evil.example/cb"] }]), false), /redirect_uris/);
    const one = { client_id: "x1", name: "X", redirect_uris: ["https://x.example/cb"] };
    assert.throws(() => parseOidcClients(JSON.stringify([one, one]), false), /twice/);
    assert.throws(() => parseOidcClients(JSON.stringify([{ ...one, type: "confidential" }]), false), /client_secret_sha256/);
  });

  it("registers only the local GumaFlex client by default, and only in development", () => {
    assert.equal(parseOidcClients(undefined, false).length, 0);
    assert.equal(parseOidcClients(undefined, true)[0]?.redirectUris[0], "http://localhost:5173/auth/callback");
  });

  it("allows https and localhost http only, never a fragment", () => {
    assert.equal(isAllowedRedirectUri("https://ads.guma.one/cb"), true);
    assert.equal(isAllowedRedirectUri("http://localhost:5173/auth/callback"), true);
    assert.equal(isAllowedRedirectUri("http://ads.guma.one/cb"), false);
    assert.equal(isAllowedRedirectUri("https://ads.guma.one/cb#x"), false);
  });
});

describe("authorize request", () => {
  it("accepts a well-formed PKCE request and keeps only known scopes", () => {
    const result = validateAuthorizeRequest(authorizeParams({ scope: "openid email shopping" }), [ADS]);
    assert.ok(result.ok);
    assert.deepEqual(result.request.scopes, ["openid", "email"]);
    assert.equal(result.request.state, "st-1");
  });

  it("never redirects to an unknown client or unregistered redirect", () => {
    const unknown = validateAuthorizeRequest(authorizeParams({ client_id: "stranger" }), [ADS]);
    assert.equal(unknown.ok, false);
    assert.equal(!unknown.ok && unknown.redirectable, false);
    const wrongUri = validateAuthorizeRequest(authorizeParams({ redirect_uri: "https://ads.guma.one/auth/callback/extra" }), [ADS]);
    assert.equal(!wrongUri.ok && wrongUri.redirectable, false);
  });

  it("requires PKCE S256, response_type=code and the openid scope", () => {
    const cases: Record<string, string | null>[] = [
      { code_challenge_method: "plain" },
      { code_challenge: null },
      { code_challenge: "short" },
      { response_type: "token" },
      { scope: "profile email" },
    ];
    for (const bad of cases) {
      const result = validateAuthorizeRequest(authorizeParams(bad), [ADS]);
      assert.equal(result.ok, false, JSON.stringify(bad));
      assert.equal(!result.ok && result.redirectable, true);
    }
  });

  it("rejects repeated parameters", () => {
    const params = authorizeParams();
    params.append("scope", "openid");
    assert.equal(validateAuthorizeRequest(params, [ADS]).ok, false);
  });

  it("adds iss to the redirect and keeps the app's own query", () => {
    const url = new URL(redirectWithParams("https://ads.guma.one/cb?x=1", ISSUER, { code: "c", state: "s", nonce: null }));
    assert.equal(url.searchParams.get("x"), "1");
    assert.equal(url.searchParams.get("code"), "c");
    assert.equal(url.searchParams.get("iss"), ISSUER);
    assert.equal(url.searchParams.has("nonce"), false);
  });
});

describe("PKCE", () => {
  it("matches the RFC 7636 test vector", async () => {
    assert.equal(await pkceChallengeFor("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("rejects a wrong or malformed verifier", async () => {
    const challenge = await pkceChallengeFor(VERIFIER);
    assert.equal(await verifyPkce(VERIFIER, challenge), true);
    assert.equal(await verifyPkce(`${VERIFIER}x`, challenge), false);
    assert.equal(await verifyPkce("too-short", challenge), false);
  });
});

describe("who may sign in to other apps", () => {
  it("allows sellers and shop staff with a confirmed email", () => {
    assert.equal(ssoEligibility(seller).ok, true);
    assert.equal(ssoEligibility({ ...seller, role: "seller_staff" }).ok, true);
  });

  it("refuses support access, partners, platform admins, unverified and shopless accounts", () => {
    for (const user of [
      { ...seller, supportAccess: true },
      { ...seller, partnerAccess: "partner-9" },
      { ...seller, role: "super_admin" },
      { ...seller, role: "partner" },
      { ...seller, role: "customer" },
      { ...seller, emailVerified: false },
      { ...seller, tenantId: null },
    ]) {
      assert.equal(ssoEligibility(user).ok, false, JSON.stringify(user));
    }
  });
});

describe("authorization code", () => {
  it("round-trips and is never valid for another issuer", async () => {
    const code = await codeFor(ADS);
    const claims = await verifyAuthorizationCode(code, ISSUER);
    assert.equal(claims?.sub, seller.userId);
    assert.equal(claims?.clientId, ADS.clientId);
    assert.equal(await verifyAuthorizationCode(code, "https://other.example"), null);
  });

  it("is a purpose token, so it never works as a Guma Kart session", async () => {
    const { verifySessionToken } = await import("./session");
    assert.equal(await verifySessionToken(await codeFor(ADS)), null);
  });
});

describe("token endpoint", () => {
  it("exchanges a code for ES256 access and ID tokens", async () => {
    const d = deps();
    const result = await handleTokenRequest({ form: tokenForm(await codeFor(ADS)), authorization: null, issuer: ISSUER, clients: [ADS], deps: d });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const idToken = decodeJwt(String(result.body.id_token));
    assert.equal(idToken.iss, ISSUER);
    assert.equal(idToken.aud, ADS.clientId);
    assert.equal(idToken.nonce, "n-1");
    assert.equal(idToken.email, seller.email);
    assert.equal(idToken.guma_tenant_id, seller.tenantId);
    assert.equal(idToken.guma_shop_role, "owner");
    assert.equal(decodeProtectedHeader(String(result.body.access_token)).typ, "at+jwt");
    assert.equal(decodeProtectedHeader(String(result.body.id_token)).alg, "ES256");
    assert.equal(result.body.expires_in, 3600);
  });

  it("refuses a code used twice", async () => {
    const d = deps();
    const code = await codeFor(ADS);
    assert.equal((await handleTokenRequest({ form: tokenForm(code), authorization: null, issuer: ISSUER, clients: [ADS], deps: d })).status, 200);
    const replay = await handleTokenRequest({ form: tokenForm(code), authorization: null, issuer: ISSUER, clients: [ADS], deps: d });
    assert.equal(replay.status, 400);
    assert.equal(replay.body.error, "invalid_grant");
  });

  it("refuses a wrong verifier, redirect or client, and doesn't burn the code doing so", async () => {
    const d = deps();
    const code = await codeFor(ADS);
    const other: OidcClient = { ...ADS, clientId: "gumapulse", redirectUris: ["https://pulse.guma.one/cb"] };
    for (const form of [
      tokenForm(code, ADS, { code_verifier: `${VERIFIER}x` }),
      tokenForm(code, ADS, { redirect_uri: "https://ads.guma.one/other" }),
      tokenForm(code, other),
    ]) {
      const result = await handleTokenRequest({ form, authorization: null, issuer: ISSUER, clients: [ADS, other], deps: d });
      assert.equal(result.body.error, "invalid_grant");
    }
    assert.equal(d.consumed.size, 0);
    assert.equal((await handleTokenRequest({ form: tokenForm(code), authorization: null, issuer: ISSUER, clients: [ADS], deps: d })).status, 200);
  });

  it("refuses a user who signed out everywhere since the code was issued", async () => {
    const result = await handleTokenRequest({
      form: tokenForm(await codeFor(ADS)), authorization: null, issuer: ISSUER, clients: [ADS], deps: deps({ isCurrent: async () => false }),
    });
    assert.equal(result.body.error, "invalid_grant");
  });

  it("requires the secret from a confidential client", async () => {
    const code = await codeFor(SERVER);
    const noSecret = await handleTokenRequest({ form: tokenForm(code, SERVER), authorization: null, issuer: ISSUER, clients: [SERVER], deps: deps() });
    assert.equal(noSecret.status, 401);
    const basic = `Basic ${btoa(`${SERVER.clientId}:${SECRET}`)}`;
    const ok = await handleTokenRequest({ form: tokenForm(code, SERVER), authorization: basic, issuer: ISSUER, clients: [SERVER], deps: deps() });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
  });

  it("only supports the authorization_code grant", async () => {
    const result = await handleTokenRequest({
      form: new URLSearchParams({ grant_type: "password" }), authorization: null, issuer: ISSUER, clients: [ADS], deps: deps(),
    });
    assert.equal(result.body.error, "unsupported_grant_type");
  });
});

describe("userinfo endpoint", () => {
  async function accessToken(): Promise<string> {
    const result = await handleTokenRequest({ form: tokenForm(await codeFor(ADS)), authorization: null, issuer: ISSUER, clients: [ADS], deps: deps() });
    return String(result.body.access_token);
  }

  it("returns the claims for the token's scopes", async () => {
    const result = await handleUserinfoRequest({ authorization: `Bearer ${await accessToken()}`, issuer: ISSUER, deps: deps() });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, {
      sub: seller.userId,
      name: seller.displayName,
      guma_role: "seller_owner",
      guma_shop_role: "owner",
      guma_tenant_id: seller.tenantId,
      guma_tenant_slug: seller.tenantSlug,
      guma_tenant_name: seller.tenantName,
      email: seller.email,
      email_verified: true,
    });
  });

  it("cuts other apps off after sign out everywhere or a suspension", async () => {
    const token = await accessToken();
    const result = await handleUserinfoRequest({ authorization: `Bearer ${token}`, issuer: ISSUER, deps: deps({ isCurrent: async () => false }) });
    assert.equal(result.status, 401);
    assert.match(result.headers?.["WWW-Authenticate"] ?? "", /invalid_token/);
  });

  it("refuses ID tokens, codes and tokens from another issuer", async () => {
    const tokens = await handleTokenRequest({ form: tokenForm(await codeFor(ADS)), authorization: null, issuer: ISSUER, clients: [ADS], deps: deps() });
    for (const token of [String(tokens.body.id_token), await codeFor(ADS)]) {
      assert.equal((await handleUserinfoRequest({ authorization: `Bearer ${token}`, issuer: ISSUER, deps: deps() })).status, 401);
    }
    assert.equal((await handleUserinfoRequest({ authorization: `Bearer ${String(tokens.body.access_token)}`, issuer: "https://other.example", deps: deps() })).status, 401);
  });
});

describe("discovery and keys", () => {
  it("publishes the endpoints under the issuer and a public key only", async () => {
    const doc = discoveryDocument(ISSUER);
    assert.equal(doc.authorization_endpoint, `${ISSUER}/oauth/authorize`);
    assert.deepEqual(doc.code_challenge_methods_supported, ["S256"]);
    const { keys } = await getJwks();
    assert.equal(keys.length, 1);
    assert.equal(keys[0]?.d, undefined);
    assert.equal(keys[0]?.kty, "EC");
  });
});
