import { Fragment, type ReactNode } from "react";
import {
  orderShopSections,
  RENDERER_SECTIONS,
  type SectionIdOf,
  type SectionRenderer,
} from "@gumakart/storefront-themes";
import type { DemoTenant } from "@/lib/demo-data";

/**
 * Draws a template's blocks in the order the seller set in the My shop editor, leaving
 * out the ones they hid. The template passes every block it has; the type makes sure
 * the keys match the list in @gumakart/storefront-themes (sections.ts).
 */
export function ShopSections<R extends SectionRenderer>({
  renderer,
  tenant,
  blocks,
}: {
  renderer: R;
  tenant: DemoTenant;
  blocks: Record<SectionIdOf<R>, ReactNode>;
}) {
  const ordered = orderShopSections(RENDERER_SECTIONS[renderer], tenant.shopTheme.sections);
  const byId = blocks as Record<string, ReactNode>;
  return (
    <>
      {ordered
        .filter((section) => !section.hidden)
        .map((section) => (
          <Fragment key={section.id}>{byId[section.id]}</Fragment>
        ))}
    </>
  );
}
