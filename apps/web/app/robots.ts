import type { MetadataRoute } from "next";
import { storefrontBase } from "@/lib/link-preview";

/**
 * The domain's one robots.txt (crawlers never read /{shop}/robots.txt). Public pages and live shops
 * are open; private buyer pages stay out: order and tracking pages (they carry an
 * access token), accounts, previews and the opt-out page. Points crawlers at /sitemap.xml.
 */
export default function robots(): MetadataRoute.Robots {
  const base = storefrontBase();
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Not /c/: checkout links are shared in chats and their previews must load; their own page
        // already tells search engines not to list it (noindex).
        disallow: ["/api/", "/t/", "/account", "/preview/", "/stop", "/*/orders/", "/*/reorder/"],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
