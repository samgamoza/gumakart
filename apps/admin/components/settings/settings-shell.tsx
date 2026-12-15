"use client";

import { PatternAdminShell } from "@/components/pattern-admin-shell";
import { useT } from "@/lib/i18n/client";

export function SettingsPageLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <PatternAdminShell title={title}>
      <p className="mb-6 text-sm text-muted-foreground">{t(description)}</p>
      {children}
    </PatternAdminShell>
  );
}

/** @deprecated use SettingsPageLayout */
export const SettingsShell = SettingsPageLayout;
