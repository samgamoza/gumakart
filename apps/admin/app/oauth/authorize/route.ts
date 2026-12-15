import { clearSessionCookieHeader, getSessionFromRequest, isSessionCurrent } from "@gumakart/auth";
import {
  createAuthorizationCode,
  getOidcIssuer,
  loadOidcClients,
  redirectWithParams,
  ssoEligibility,
  validateAuthorizeRequest,
  type OidcClient,
} from "@gumakart/auth/oidc";
import { oidcRedirect, signInErrorPage } from "@/lib/oidc-http";

export const dynamic = "force-dynamic";

/**
 * "Sign in with Guma One": the browser arrives here from another Guma app. Signed in to
 * Guma Kart already → straight back to the app with a code. Not signed in → Guma Kart's own
 * login page (every method, two-step included), which returns here afterwards.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const issuer = getOidcIssuer(request.url);

  let clients: OidcClient[];
  try {
    clients = loadOidcClients();
  } catch (error) {
    console.error("[oidc] OIDC_CLIENTS is misconfigured:", error);
    return signInErrorPage(500, "Guma One sign-in is not set up correctly. Our team has been notified.");
  }

  const validation = validateAuthorizeRequest(url.searchParams, clients);
  if (!validation.ok) {
    if (!validation.redirectable) return signInErrorPage(400, validation.description);
    return oidcRedirect(
      redirectWithParams(validation.redirectUri, issuer, {
        error: validation.error,
        error_description: validation.description,
        state: validation.state,
      })
    );
  }
  const { request: authRequest } = validation;
  const back = (params: Record<string, string | null>) =>
    oidcRedirect(redirectWithParams(authRequest.redirectUri, issuer, { ...params, state: authRequest.state }));

  const session = await getSessionFromRequest(request);
  const signedIn = session !== null && (await isSessionCurrent(session.userId, session.sessionVersion));
  if (!session || !signedIn) {
    if (authRequest.prompt === "none") {
      return back({ error: "login_required", error_description: "Sign in to Guma One first." });
    }
    const login = new URL("/login", request.url);
    login.searchParams.set("next", `${url.pathname}${url.search}`);
    const response = oidcRedirect(login.toString());
    // A revoked cookie would otherwise make the middleware bounce /login to /launch.
    if (session) response.headers.append("Set-Cookie", clearSessionCookieHeader());
    return response;
  }

  const eligibility = ssoEligibility(session);
  if (!eligibility.ok) return back({ error: "access_denied", error_description: eligibility.reason });

  const code = await createAuthorizationCode({
    issuer,
    userId: session.userId,
    sessionVersion: session.sessionVersion,
    authTime: session.iat,
    request: authRequest,
  });
  return back({ code });
}
