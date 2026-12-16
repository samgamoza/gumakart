import { storefrontBase } from "@/lib/link-preview";
import { PUBLIC_PAGES, urlSetXml } from "@/lib/sitemap";

/** GumaKart's own public pages (home, pricing, help, legal…). Shops have their own sitemaps. */
export const revalidate = 86400;

export async function GET() {
  const base = storefrontBase();
  const xml = urlSetXml(PUBLIC_PAGES.map((path) => ({ loc: `${base}${path}` })));
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=86400" },
  });
}
