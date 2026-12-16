/** Sitemap XML (sitemaps.org 0.9). Kept tiny and escaped: shop slugs and product slugs come from sellers. */

/** GumaKart's own public pages. Demo and test pages (/model, /kart, /frontend*) are left out. */
export const PUBLIC_PAGES = ["/", "/pricing", "/about", "/contact", "/faq", "/help", "/blog", "/careers", "/terms", "/privacy", "/refunds"] as const;

export interface SitemapEntry {
  loc: string;
  lastModified?: Date | null;
}

export function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

const lastmod = (d?: Date | null) => (d && Number.isFinite(d.getTime()) ? `\n    <lastmod>${d.toISOString()}</lastmod>` : "");

export function sitemapIndexXml(entries: SitemapEntry[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map((e) => `  <sitemap>\n    <loc>${escapeXml(e.loc)}</loc>${lastmod(e.lastModified)}\n  </sitemap>`).join("\n")}
</sitemapindex>
`;
}

export function urlSetXml(entries: SitemapEntry[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map((e) => `  <url>\n    <loc>${escapeXml(e.loc)}</loc>${lastmod(e.lastModified)}\n  </url>`).join("\n")}
</urlset>
`;
}
