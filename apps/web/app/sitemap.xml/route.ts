import { listSitemapShops } from "@gumakart/db";
import { storefrontBase } from "@/lib/link-preview";
import { sitemapIndexXml } from "@/lib/sitemap";

/**
 * The domain's sitemap index: the GumaKart pages, then one sitemap per live shop (its home and every
 * active product, at /{shop}/sitemap.xml). Shops hidden from search in their SEO settings, pending or
 * suspended shops, and shops with no live products are left out (listSitemapShops).
 */
// Read live on each request (a build-time copy would have no shops); crawlers cache it for an hour.
export const dynamic = "force-dynamic";

export async function GET() {
  const base = storefrontBase();
  const shops = await listSitemapShops().catch((error) => {
    console.error("[sitemap] could not list shops", error);
    return [];
  });
  const xml = sitemapIndexXml([
    { loc: `${base}/sitemap-pages.xml` },
    ...shops.map((s) => ({ loc: `${base}/${encodeURIComponent(s.slug)}/sitemap.xml`, lastModified: s.lastModified })),
  ]);
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
