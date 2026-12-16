import { getOidcIssuer, handleTokenRequest, loadOidcClients, type OidcClient } from "@gumakart/auth/oidc";
import { corsHeaders, endpointResponse, NO_STORE, oidcDeps } from "@/lib/oidc-http";

export const dynamic = "force-dynamic";

function clientsOrNull(): OidcClient[] | null {
  try {
    return loadOidcClients();
  } catch (error) {
    console.error("[oidc] OIDC_CLIENTS is misconfigured:", error);
    return null;
  }
}

export function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request, clientsOrNull() ?? []) });
}

/** Code → access and ID tokens (RFC 6749 §4.1.3, PKCE RFC 7636). */
export async function POST(request: Request) {
  const clients = clientsOrNull();
  if (!clients) {
    return Response.json({ error: "server_error", error_description: "Sign-in is misconfigured." }, { status: 500, headers: NO_STORE });
  }
  const cors = corsHeaders(request, clients);

  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) {
    return endpointResponse(
      { status: 400, body: { error: "invalid_request", error_description: "Send the token request as application/x-www-form-urlencoded." } },
      cors
    );
  }

  // A crash here must still answer the calling app with its CORS headers; otherwise the
  // browser hides the response and the app can only report "Failed to fetch".
  try {
    const form = new URLSearchParams(await request.text());
    const result = await handleTokenRequest({
      form,
      authorization: request.headers.get("authorization"),
      issuer: getOidcIssuer(request.url),
      clients,
      deps: oidcDeps,
    });
    if (result.status >= 400) {
      console.warn(JSON.stringify({ event: "oidc_token_refused", client_id: form.get("client_id"), error: result.body.error }));
    }
    return endpointResponse(result, cors);
  } catch (error) {
    console.error("[oidc] token request failed:", error);
    return endpointResponse({ status: 500, body: { error: "server_error", error_description: "Sign-in could not be completed. Try again." } }, cors);
  }
}
