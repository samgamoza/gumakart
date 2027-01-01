import { getUserSessionById, isSessionCurrent } from "@gumakart/auth";
import { clientOrigins, type EndpointResult, type OidcClient, type OidcDeps } from "@gumakart/auth/oidc";
import { consumeTokenOnce } from "@gumakart/db";

/** The database calls the OIDC endpoints need. */
export const oidcDeps: OidcDeps = {
  consumeOnce: consumeTokenOnce,
  loadUser: getUserSessionById,
  isCurrent: isSessionCurrent,
};

/** Tokens and codes must never be cached by a browser or a proxy. */
export const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;

/**
 * CORS for the token and userinfo endpoints: only the origins of registered redirect URIs
 * (a browser app like GumaFlex calls them directly). Never credentials: these endpoints
 * authenticate with the code, the client secret or the Bearer token, not cookies.
 */
export function corsHeaders(request: Request, clients: readonly OidcClient[]): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!origin || !clientOrigins(clients).has(origin)) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

/** Public, cacheable documents (discovery, JWKS) are readable from any origin. */
export const PUBLIC_CORS = { "Access-Control-Allow-Origin": "*" } as const;

export function endpointResponse(result: EndpointResult, extraHeaders: Record<string, string>): Response {
  return Response.json(result.body, {
    status: result.status,
    headers: { ...NO_STORE, ...extraHeaders, ...(result.headers ?? {}) },
  });
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/**
 * Shown instead of redirecting when the app or its redirect address can't be trusted: an
 * error must never be sent to an unregistered address.
 */
export function signInErrorPage(status: number, message: string): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Guma One sign-in</title><style>body{font-family:system-ui,sans-serif;background:#f6f4ed;color:#14170f;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}main{max-width:420px;background:#fff;border:1px solid #d8d3c1;border-radius:12px;padding:24px}h1{font-size:18px;margin:0 0 8px}p{font-size:14px;line-height:1.5;color:#2b3026;margin:0 0 12px}a{color:#0f6b4f;font-weight:600}</style></head><body><main><h1>Guma One sign-in couldn't continue</h1><p>${escapeHtml(message)}</p><p>Go back to the app and try again, or <a href="/">open Guma Kart</a>.</p></main></body></html>`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", ...NO_STORE, "Referrer-Policy": "no-referrer" },
  });
}

/** A redirect that also keeps the code out of Referer headers and caches. */
export function oidcRedirect(location: string): Response {
  return new Response(null, {
    status: 302,
    headers: { Location: location, ...NO_STORE, "Referrer-Policy": "no-referrer" },
  });
}
