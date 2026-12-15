import { getJwks } from "@gumakart/auth/oidc";
import { PUBLIC_CORS } from "@/lib/oidc-http";

export const dynamic = "force-dynamic";

/** Public signing keys: any Guma app can verify Guma One tokens locally with these. */
export async function GET() {
  return Response.json(await getJwks(), {
    headers: { ...PUBLIC_CORS, "Cache-Control": "public, max-age=300" },
  });
}
