"use client";

import type { DemoTenant } from "@/lib/demo-data";
import { ShopAssistant } from "@/components/storefront/shop-assistant";
import {
  AirconAbout,
  AirconFooter,
  AirconHeader,
  AirconHero,
  AirconProducts,
  AirconQuote,
  AirconServices,
} from "./aircon-sections";
import { AIRCON_DEFAULT_ACCENT, AIRCON_DEFAULT_PRIMARY } from "./aircon-utils";
import "./aircon-theme.css";
import { ShopSections } from "@/components/storefront/shop-sections";

export function AirconStorefront({ tenant }: { tenant: DemoTenant }) {
  const primary = tenant.shopTheme.primaryColor || AIRCON_DEFAULT_PRIMARY;
  const accent = tenant.shopTheme.accentColor || AIRCON_DEFAULT_ACCENT;

  return (
    <div
      className="ac-root min-h-screen"
      style={{
        ["--ac-primary" as string]: primary,
        ["--ac-accent" as string]: accent,
      }}
    >
      <AirconHeader tenant={tenant} />
      <main>
        <ShopSections
          renderer="aircon"
          tenant={tenant}
          blocks={{
            hero: <AirconHero tenant={tenant} />,
            about: <AirconAbout tenant={tenant} />,
            services: <AirconServices />,
            products: <AirconProducts tenant={tenant} />,
            quote: <AirconQuote tenant={tenant} />,
          }}
        />
      </main>
      <AirconFooter tenant={tenant} />
      {(tenant.storeSettings.shopAssistant.enabled || tenant.storeSettings.shopAssistant.humanInbox !== false) && (
        <ShopAssistant
          tenantSlug={tenant.slug}
          shopName={tenant.name}
          assistant={tenant.storeSettings.shopAssistant}
        />
      )}
    </div>
  );
}
