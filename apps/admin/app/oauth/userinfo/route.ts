import { getOidcIssuer, handleUserinfoRequest, loadOidcClients, type OidcClient } from "@gumakart/auth/oidc";
import { corsHeaders, endpointResponse, oidcDeps } from "@/lib/oidc-http";

export const dynamic = "force-dynamic";

function clients(): OidcClient[] {
  try {
    return loadOidcClients();
  } catch (error) {
    console.error("[oidc] OIDC_CLIENTS is misconfigured:", error);
    return [];
  }
}

export function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request, clients()) });
}

/**
 * The signed-in user's claims. Other Guma apps call this to check an access token, which
 * also honours "sign out everywhere" and suspensions in Guma Kart.
 */
async function userinfo(request: Request) {
  const result = await handleUserinfoRequest({
    authorization: request.headers.get("authorization"),
    issuer: getOidcIssuer(request.url),
    deps: oidcDeps,
  });
  return endpointResponse(result, corsHeaders(request, clients()));
}

export const GET = userinfo;
export const POST = userinfo;
