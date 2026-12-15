import { discoveryDocument, getOidcIssuer } from "@gumakart/auth/oidc";
import { PUBLIC_CORS } from "@/lib/oidc-http";

export const dynamic = "force-dynamic";

/** OpenID Connect discovery for "Sign in with Guma One". */
export function GET(request: Request) {
  return Response.json(discoveryDocument(getOidcIssuer(request.url)), {
    headers: { ...PUBLIC_CORS, "Cache-Control": "public, max-age=300" },
  });
}
