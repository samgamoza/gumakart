"use client";

import { AdminShell } from "@/components/admin-shell";
import { SweetDashboardShell, useTenantPattern } from "@/components/sweet-dashboard-shell";
import { useT } from "@/lib/i18n/client";

export function PatternAdminShell({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  const { patternId, loading } = useTenantPattern();
  const t = useT();

  if (loading) {
    return (
      <AdminShell title={title} description={description}>
        <p className="text-sm text-gray-500">{t("Loading…")}</p>
      </AdminShell>
    );
  }

  if (patternId === "simply-sweet") {
    return (
      <SweetDashboardShell title={title} description={description}>
        {children}
      </SweetDashboardShell>
    );
  }

  return (
    <AdminShell title={title} description={description}>
      {children}
    </AdminShell>
  );
}
