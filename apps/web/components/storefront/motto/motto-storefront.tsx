"use client";

import type { DemoTenant } from "@/lib/demo-data";
import { ShopAssistant } from "@/components/storefront/shop-assistant";
import {
  MottoCategories,
  MottoFooter,
  MottoHeader,
  MottoHero,
  MottoProducts,
} from "./motto-sections";
import "./motto-theme.css";
import { ShopSections } from "@/components/storefront/shop-sections";

export function MottoStorefront({ tenant }: { tenant: DemoTenant }) {
  const primary = tenant.shopTheme.primaryColor;
  const accent = tenant.shopTheme.accentColor;

  return (
    <div
      className="mt-root min-h-screen"
      style={{
        ["--mt-primary" as string]: primary,
        ["--mt-accent" as string]: accent,
      }}
    >
      <MottoHeader tenant={tenant} />
      <main>
        <ShopSections
          renderer="motto"
          tenant={tenant}
          blocks={{
            hero: <MottoHero tenant={tenant} />,
            categories: <MottoCategories tenant={tenant} />,
            products: <MottoProducts tenant={tenant} />,
          }}
        />
      </main>
      <MottoFooter tenant={tenant} />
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
