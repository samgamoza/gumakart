import type { Metadata } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import { getStorefrontTenant } from "@/lib/get-storefront-tenant";
import { StorefrontTracking } from "@/components/storefront/storefront-tracking";
import { StorefrontJsonLd } from "@/components/storefront/storefront-json-ld";
import { VariantProductRegistry } from "@/components/storefront/variant-product-registry";
import { AttributionCapture } from "@/components/storefront/attribution-capture";
import { ReferralCapture } from "@/components/referral-capture";
import { shopPreviewMetadata } from "@/lib/link-preview";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

interface LayoutProps {
  children: React.ReactNode;
  params: Promise<{ tenantSlug: string }>;
}

export default async function TenantStorefrontLayout({ children, params }: LayoutProps) {
  const { tenantSlug } = await params;
  const tenant = await getStorefrontTenant(tenantSlug);

  return (
    <div className={`${spaceGrotesk.variable} ${inter.variable}`}>
      {tenant && <StorefrontTracking tracking={tenant.storeSettings.tracking} />}
      {tenant && <AttributionCapture tenantSlug={tenant.slug} />}
      {tenant && <ReferralCapture slug={tenant.slug} />}
      {tenant && (
        <VariantProductRegistry
          tenantSlug={tenant.slug}
          products={tenant.products.filter((p) => p.variants?.length).map((p) => ({ id: p.id, slug: p.slug }))}
        />
      )}
      {tenant?.seo?.jsonLd &&
        Array.isArray(tenant.seo.jsonLd) &&
        tenant.seo.jsonLd.length > 0 && (
        <StorefrontJsonLd blocks={tenant.seo.jsonLd} />
      )}
      {children}
    </div>
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tenantSlug: string }>;
}): Promise<Metadata> {
  const { tenantSlug } = await params;
  const tenant = await getStorefrontTenant(tenantSlug);
  if (!tenant) return {};
  // Title, line and a real photo for link cards in Messenger / Facebook (seller SEO fields win).
  return shopPreviewMetadata(tenant);
}
