import { ssoEligibility, verifyAccessToken, getOidcIssuer, loadOidcClients, clientOrigins, type OidcClient } from "@gumakart/auth/oidc";
import { NO_STORE, oidcDeps } from "@/lib/oidc-http";

/**
 * GumaFlex's project store (docs/GUMAFLEX-SYNC.md). The browser app calls /api/flex directly
 * with the Guma One access token it signed in with; there is no cookie. Only a token issued to
 * the GumaFlex client is accepted, so another Guma app's token can't read a seller's projects.
 * Every handler must call flexUserId; scripts/route-audit.test.mjs counts it as the guard.
 */
const FLEX_CLIENT_IDS = new Set(["gumaads", "gumaads-dev"]);

function clients(): OidcClient[] {
  try {
    return loadOidcClients();
  } catch (error) {
    console.error("[flex] OIDC_CLIENTS is misconfigured:", error);
    return [];
  }
}

/** CORS for the registered addresses of the GumaFlex client only. Never credentials. */
export function flexCors(request: Request): Record<string, string> {
  const origin = request.headers.get("origin");
  const allowed = clientOrigins(clients().filter((c) => FLEX_CLIENT_IDS.has(c.clientId)));
  if (!origin || !allowed.has(origin)) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

export const flexPreflight = (request: Request) => new Response(null, { status: 204, headers: flexCors(request) });

export function flexJson(request: Request, body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...flexCors(request) } });
}

export const flexError = (request: Request, status: number, error: string) => flexJson(request, { error }, status);

/** The user id behind a valid GumaFlex access token, or null. */
export async function flexUserId(request: Request): Promise<string | null> {
  const header = request.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) return null;
  const claims = await verifyAccessToken(token, getOidcIssuer(request.url));
  if (!claims || !FLEX_CLIENT_IDS.has(claims.clientId)) return null;
  if (!(await oidcDeps.isCurrent(claims.sub, claims.sessionVersion))) return null;
  const user = await oidcDeps.loadUser(claims.sub);
  if (!user || !ssoEligibility(user).ok) return null;
  return claims.sub;
}
