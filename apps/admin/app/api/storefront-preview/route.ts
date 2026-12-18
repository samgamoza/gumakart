import { NextResponse } from "next/server";
import { signStorefrontPreviewToken } from "@gumakart/services";
import { ApiAuthError, requireTenantSession } from "@/lib/api-auth";
import { storefrontBaseUrl } from "@/lib/utils";

/**
 * Opens the signed-in seller's draft storefront. The storefront is on another
 * host, so we hand it a short-lived signed token instead of a session cookie.
 * Anyone can still see the live shop; only drafts need this.
 *
 * `?format=json` returns the address instead of redirecting, for the My shop editor's
 * preview frame; that address carries `embed=1` so the storefront allows the frame.
 */
export async function GET(request: Request) {
  const wantsJson = new URL(request.url).searchParams.get("format") === "json";
  try {
    const session = await requireTenantSession();
    const token = signStorefrontPreviewToken(session.tenantSlug);
    const target = new URL(`${storefrontBaseUrl}/${encodeURIComponent(session.tenantSlug)}`);
    target.searchParams.set("preview", "1");
    target.searchParams.set("pt", token);
    if (wantsJson) {
      target.searchParams.set("embed", "1");
      return NextResponse.json(
        { ok: true, url: target.toString() },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.redirect(target.toString(), 302);
  } catch (error) {
    if (wantsJson) {
      const status = error instanceof ApiAuthError ? error.status : 500;
      if (!(error instanceof ApiAuthError)) console.error("[storefront-preview]", error);
      return NextResponse.json({ ok: false, error: "Preview didn't load. Try again." }, { status });
    }
    if (error instanceof ApiAuthError) {
      return NextResponse.redirect(new URL("/login", request.url), 302);
    }
    console.error("[storefront-preview]", error);
    // This opens in a new tab, so show a page the seller can act on, not raw JSON.
    return new NextResponse(PREVIEW_ERROR_HTML, {
      status: 500,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}

const PREVIEW_ERROR_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Preview didn't open</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fbfdfc;color:#0e1b16;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:22rem;padding:2rem 1.5rem;text-align:center}
h1{font-size:1.375rem;margin:0 0 .5rem}
p{margin:0 0 1.5rem;color:#4b5d55;line-height:1.5}
a{display:inline-flex;min-height:44px;align-items:center;padding:0 1.25rem;border-radius:999px;font-weight:600;text-decoration:none}
.primary{background:#047857;color:#fff}
.secondary{color:#047857}
</style></head>
<body><main>
<h1>Your preview didn't open</h1>
<p>Try again in a moment. Your saved changes are safe.</p>
<a class="primary" href="/api/storefront-preview">Try again</a><br>
<a class="secondary" href="/launch">Back to Online store</a>
</main></body></html>`;
