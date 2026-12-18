"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Link2,
  LayoutDashboard,
  Menu,
  Package,
  ShoppingBag,
  X,
  ExternalLink,
  Gem,
  LogOut,
  Monitor,
  Rocket,
  Search,
  Settings,
  Store,
} from "lucide-react";
import { GumaMark } from "@gumakart/ui";
import { UpgradeGateModal } from "@/components/plan/upgrade-gate-modal";
import { PlanTierBadge } from "@/components/plan/plan-tier-badge";
import { useTenantPlan } from "@/components/plan/use-tenant-plan";
import { DASHBOARD_NAV, allNavDestinations, locate, type DashboardNavItem, type NavPage } from "@/lib/dashboard-nav";
import { canOpenPage, ROLE_LABELS, shopRoleOf } from "@gumakart/db/staff-permissions";
import { SETTINGS_SECTIONS } from "@/lib/settings-nav";
import { planAtLeast, upgradeHref, type SubscriptionPlan } from "@/lib/plan-access";
import { SuspendedShopNotice } from "@/components/suspended-shop-notice";
import { SupportAccessBanner } from "@/components/support-access-banner";
import { PartnerAccessBanner } from "@/components/partner-access-banner";
import { NewOrderAlerts } from "@/components/new-order-alerts";
import { PlanNoticeBanner } from "@/components/plan-notice-banner";
import { storefrontBaseUrl } from "@/lib/utils";
import { ThemeToggle } from "@/components/theme-toggle";
import { LanguageToggle } from "@/components/language-toggle";
import { useT } from "@/lib/i18n/client";

interface SessionUser {
  role: string;
  staffRole?: string | null;
  tenantName: string;
  tenantSlug: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  phoneVerified?: boolean;
  tenantStatus?: string;
  supportAccess?: boolean;
  partnerAccess?: { partnerName: string; shopName: string } | null;
}

interface GateTarget {
  item: { id: string; label: string; minPlan?: SubscriptionPlan; description?: string };
}

/** Reports the page's own `?tab=` value. In its own Suspense so pages can still prerender. */
function TabParamWatcher({ onChange }: { onChange: (tab: string | null) => void }) {
  const tab = useSearchParams().get("tab");
  useEffect(() => onChange(tab), [tab, onChange]);
  return null;
}

export function AdminShell({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useT();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [search, setSearch] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [tabParam, setTabParam] = useState<string | null>(null);
  // The one menu entry (or settings section), tab and page this address belongs to.
  const here = useMemo(() => locate(pathname, tabParam), [pathname, tabParam]);
  // Settings pages, including the few that have no section of their own (wallet, KYC).
  const inSettings = here.settingsHref !== null || (here.itemId === null && pathname.startsWith("/settings"));
  // Phones: a long tab row scrolls sideways, so bring the current tab into view.
  const tabRowRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const row = tabRowRef.current;
    const current = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && current) row.scrollLeft = current.offsetLeft - (row.clientWidth - current.offsetWidth) / 2;
  }, [here.itemId, here.settingsHref, here.activeTab]);
  const [settingsOpen, setSettingsOpen] = useState(pathname.startsWith("/settings"));
  // Phones: the sidebar is a slide-in drawer opened from the top bar.
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);
  // Drawer: Escape closes it and the page behind doesn't scroll while it's open.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [menuOpen]);
  const [gateTarget, setGateTarget] = useState<GateTarget | null>(null);
  const { plan, planLabel, credits, tenant, loading: planLoading } = useTenantPlan();

  useEffect(() => {
    if (inSettings) setSettingsOpen(true);
  }, [inSettings]);

  useEffect(() => {
    const defaults: Record<string, boolean> = {};
    for (const group of DASHBOARD_NAV) {
      if (group.defaultOpen) defaults[group.id] = true;
      if (group.items.some((item) => pathname.startsWith(item.href) && item.href !== "/")) {
        defaults[group.id] = true;
      }
    }
    setOpenGroups((prev) => ({ ...defaults, ...prev }));
  }, [pathname]);

  useEffect(() => {
    Promise.all([
      fetch("/api/auth/session").then((res) => res.json()),
      fetch("/api/shop")
        .then((res) => res.json())
        .catch(() => null),
    ]).then(([sessionData, shopData]) => {
      if (sessionData.partnerRevoked) {
        window.location.href = sessionData.redirectTo ?? "/partner";
        return;
      }
      if (sessionData.ok) {
        setUser({
          ...sessionData.user,
          tenantStatus: shopData?.ok ? shopData.shop.tenant.status : tenant?.status,
          supportAccess: Boolean(sessionData.supportAccess),
          partnerAccess: sessionData.partnerAccess ?? null,
        });
      }
    });
  }, [tenant?.status]);

  // Phase 10: staff only see what their role can open (the API enforces it too).
  const shopRole = user ? shopRoleOf({ role: user.role, staffRole: user.staffRole ?? null }) : "owner";
  const filteredNav = useMemo(() => {
    const q = search.trim().toLowerCase();
    const canOpen = (href: string) => canOpenPage(shopRole, href.split("?")[0]!);
    if (q) {
      // Searching looks through every page, tabs and settings included, and links straight to it.
      const hit = (text?: string) => Boolean(text) && (text!.toLowerCase().includes(q) || t(text!).toLowerCase().includes(q));
      const results = allNavDestinations().filter((r) => canOpen(r.href) && (hit(r.label) || hit(r.description) || hit(r.within)));
      return results.length ? [{ id: "results", label: "", items: results }] : [];
    }
    // An entry shows when the role can open it or any of its tabs, and opens the first one it can.
    return DASHBOARD_NAV.map((group) => ({
      ...group,
      items: group.items.flatMap((item) => {
        const pages = (item.tabs ?? []).flatMap((tab) => (tab.pages?.length ? tab.pages : [tab]));
        const reachable = [item.href, ...pages.map((page) => page.href)].find(canOpen);
        return reachable ? [{ ...item, href: reachable }] : [];
      }),
    })).filter((group) => group.items.length > 0);
  }, [search, shopRole, t]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  function isLocked(item: { minPlan?: SubscriptionPlan }): boolean {
    if (!item.minPlan || item.minPlan === "free") return false;
    return !planAtLeast(plan, item.minPlan);
  }

  function handleNavClick(event: React.MouseEvent, item: DashboardNavItem) {
    if (!isLocked(item)) return;
    event.preventDefault();
    setGateTarget({ item });
  }

  /** A tab on a higher plan opens the same upgrade prompt as a locked menu entry. */
  function handleTabClick(event: React.MouseEvent, page: NavPage) {
    if (!isLocked(page)) return;
    event.preventDefault();
    setGateTarget({ item: { id: `tab-${page.href}`, label: page.label, minPlan: page.minPlan } });
  }

  const canOpen = (href: string) => canOpenPage(shopRole, href.split("?")[0]!);
  // Tabs and pages the role can open. A tab links to the first of its pages the role can open.
  const visibleTabs = here.tabs.flatMap((tab) => {
    const first = (tab.pages?.length ? tab.pages : [tab]).find((page) => canOpen(page.href));
    return first ? [{ tab, href: first.href }] : [];
  });
  const visiblePages = here.pages.filter((page) => canOpen(page.href));

  const storefrontBase = storefrontBaseUrl;
  const slug = user?.tenantSlug ?? tenant?.slug;
  const showUpgrade = plan !== "pro" && shopRole === "owner";
  const settingsSections = SETTINGS_SECTIONS.flatMap((section) => {
    const reachable = [section.href, ...(section.tabs ?? []).map((tab) => tab.href)].find(canOpen);
    return reachable ? [{ ...section, key: section.href, href: reachable }] : [];
  });
  const roleBadge = shopRole && shopRole !== "owner" ? ROLE_LABELS[shopRole].label : null;
  const tenantStatus = user?.tenantStatus ?? tenant?.status;
  const isSuspended = tenantStatus === "suspended";
  const supportAccess = Boolean(user?.supportAccess);
  const searching = search.trim().length > 0;
  // Phones: the four daily pages sit in a bottom bar; everything else is in the menu.
  const bottomNav = [
    { id: "overview", href: "/", label: "Home", icon: LayoutDashboard },
    { id: "orders", href: "/orders", label: "Orders", icon: ShoppingBag },
    { id: "checkout-links", href: "/checkout-links", label: "Links", icon: Link2 },
    { id: "products", href: "/products", label: "Products", icon: Package },
  ].filter((item) => canOpenPage(shopRole, item.href));

  if (isSuspended && !supportAccess) {
    return (
      <SuspendedShopNotice
        tenantName={user?.tenantName ?? tenant?.name}
        tenantSlug={slug}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <div className="relative min-h-screen bg-background text-foreground">
      {supportAccess && (
        <SupportAccessBanner
          tenantName={user?.tenantName ?? tenant?.name}
          tenantSlug={slug}
        />
      )}
      {user?.partnerAccess && <PartnerAccessBanner partnerName={user.partnerAccess.partnerName} shopName={user.partnerAccess.shopName} />}
      <NewOrderAlerts />
      <Suspense fallback={null}>
        <TabParamWatcher onChange={setTabParam} />
      </Suspense>
      {shopRole === "owner" && !supportAccess && <PlanNoticeBanner />}
      <div className="relative min-h-screen lg:flex">
      {/* Soft ambient — keep noise low so content stays readable */}
      <div className="pointer-events-none fixed inset-0 hidden grid-bg grid-bg-fade opacity-25 dark:block" />
      <div className="pointer-events-none fixed -top-48 left-0 h-[360px] w-[360px] rounded-full bg-violet-400/[0.10] blur-[100px] dark:bg-guma-purple/[0.06]" />

      <UpgradeGateModal
        open={gateTarget !== null}
        onClose={() => setGateTarget(null)}
        requiredPlan={
          (gateTarget?.item.minPlan === "pro" ? "pro" : "growth") as Exclude<
            SubscriptionPlan,
            "free"
          >
        }
        featureTitle={gateTarget ? t(gateTarget.item.label) : t("this feature")}
        featureDescription={gateTarget?.item.description ? t(gateTarget.item.description) : undefined}
        refSource={gateTarget ? `nav-${gateTarget.item.id}` : undefined}
      />

      {menuOpen ? (
        <button
          type="button"
          aria-label={t("Close menu")}
          onClick={() => setMenuOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
        />
      ) : null}

      {/* Sidebar — Guma One (drawer on phones, fixed column on desktop) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[280px] max-w-[85vw] flex-col overflow-y-auto border-r border-slate-200 bg-white transition-transform duration-200 dark:border-white/[0.08] dark:bg-guma-navy dark:glass-strong lg:sticky lg:top-0 lg:z-10 lg:h-screen lg:w-[260px] lg:max-w-none lg:shrink-0 lg:translate-x-0 ${
          menuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center">
        <Link href="/" className="flex min-w-0 flex-1 items-center gap-2.5 px-5 py-5">
          <GumaMark on="light" className="h-9 dark:hidden" />
          <GumaMark on="dark" className="hidden h-9 dark:inline-block" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">
              {user?.tenantName ?? tenant?.name ?? "Your shop"}
            </p>
            <p className="truncate text-[11px] text-slate-400">
              {user?.displayName ?? "Seller workspace"}
            </p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMenuOpen(false)}
          aria-label={t("Close menu")}
          className="mr-3 grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
        </div>

        <div className="px-5 pb-1 mono-label">{t("GumaKart seller console")}</div>

        <div className="px-4 py-3">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              aria-label={t("Find a page")}
              placeholder={t("Find a page…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-violet-400 focus:outline-none dark:border-white/10 dark:bg-guma-navy/60 dark:text-white"
            />
          </div>
        </div>

        <nav aria-label="Seller menu" className="flex-1 space-y-1 overflow-y-auto px-3 py-1">
          {searching && filteredNav.length === 0 ? (
            <p className="px-3 py-2 text-sm text-slate-500">{t("No page matches “{query}”.", { query: search.trim() })}</p>
          ) : null}
          {filteredNav.map((group) => {
            if (group.id === "settings") return null;
            const isCollapsible = group.collapsible && group.label;
            // While searching, matches inside folded groups are shown too.
            const expanded = searching || (openGroups[group.id] ?? !isCollapsible);

            return (
              <div key={group.id} className="pb-1">
                {group.label ? (
                  isCollapsible ? (
                    <button
                      type="button"
                      onClick={() =>
                        setOpenGroups((g) => ({ ...g, [group.id]: !expanded }))
                      }
                      aria-expanded={expanded}
                      aria-controls={`nav-group-${group.id}`}
                      className="mono-label flex min-h-[40px] w-full items-center justify-between rounded-lg px-2 py-1.5 hover:text-slate-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500 dark:hover:text-slate-300"
                    >
                      {t(group.label)}
                      <ChevronDown
                        className={`h-3 w-3 transition ${expanded ? "rotate-180" : ""}`}
                      />
                    </button>
                  ) : (
                    <p className="mono-label px-2 py-1.5">{t(group.label)}</p>
                  )
                ) : null}

                <div id={`nav-group-${group.id}`} className="space-y-0.5">
                {(expanded || !isCollapsible) &&
                  group.items.map((item) => {
                    const active = item.id === here.itemId;
                    const locked = isLocked(item);
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.id}
                        href={item.href}
                        onClick={(e) => handleNavClick(e, item)}
                        aria-current={active ? "page" : undefined}
                        title={item.description ? t(item.description) : undefined}
                        className={`group relative flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold transition-colors lg:min-h-[38px] lg:text-[13px] ${
                          active
                            ? "bg-violet-600 text-white shadow-md shadow-violet-600/25 dark:bg-white/[0.07] dark:shadow-none"
                            : locked
                              ? "text-slate-400 hover:bg-slate-50 dark:text-slate-500 dark:hover:bg-white/[0.03]"
                              : "text-slate-600 hover:bg-violet-50 hover:text-violet-700 dark:text-slate-400 dark:hover:bg-white/[0.04] dark:hover:text-slate-200"
                        }`}
                      >
                        {active ? (
                          <span className="absolute left-0 top-1/2 hidden h-4 w-0.5 -translate-y-1/2 rounded-full bg-guma-purple/80 dark:block" />
                        ) : null}
                        <Icon
                          className={`h-4 w-4 shrink-0 ${active ? "text-current opacity-90" : "text-slate-400 group-hover:text-current"}`}
                        />
                        <span className="flex-1 truncate">
                          {t(item.label)}
                          {item.within ? <span className="ml-1.5 font-normal opacity-60">{t("in {where}", { where: t(item.within) })}</span> : null}
                        </span>
                        {item.badge === "new" ? (
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? "bg-white/80" : "bg-violet-500 dark:bg-guma-purple/70"}`}
                            title={t("New")}
                            aria-label={t("New")}
                          />
                        ) : null}
                        {locked && item.minPlan ? (
                          <PlanTierBadge tier={item.minPlan} />
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Full settings tree */}
          <div className="mt-2 border-t border-slate-200 pt-2 dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => {
                setSettingsOpen((o) => !o);
                if (!settingsOpen && !inSettings) {
                  router.push(settingsSections[0]?.href ?? "/settings/account");
                }
              }}
              aria-expanded={settingsOpen}
              aria-current={inSettings && !here.settingsHref ? "page" : undefined}
              className={`flex min-h-[44px] w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-semibold transition-colors lg:min-h-[38px] lg:text-[13px] ${
                inSettings
                  ? "bg-violet-50 text-violet-700 dark:bg-white/[0.07] dark:text-white"
                  : "text-slate-600 hover:bg-violet-50 hover:text-violet-700 dark:text-slate-400 dark:hover:bg-white/[0.04] dark:hover:text-slate-200"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Settings className="h-4 w-4 text-slate-400" />
                {t("Settings")}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-slate-500 transition ${settingsOpen ? "rotate-180" : ""}`}
              />
            </button>
            {settingsOpen ? (
              <div className="ml-3 mt-0.5 space-y-0.5 border-l border-white/10 pl-2">
                {settingsSections.map((section) => (
                  <Link
                    key={section.key}
                    href={section.href}
                    aria-current={here.settingsHref === section.key ? "page" : undefined}
                    className={`flex min-h-[40px] items-center rounded-md px-2.5 py-1.5 text-sm transition lg:min-h-0 lg:text-xs ${
                      here.settingsHref === section.key
                        ? "font-semibold text-violet-700 dark:text-slate-100"
                        : "text-slate-500 hover:text-slate-900 dark:hover:text-slate-300"
                    }`}
                  >
                    {t(section.label)}
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
        </nav>

        {/* AI credits strip */}
        {!planLoading && credits ? (
          <div className="mx-3 mb-3 hidden rounded-2xl border border-violet-100 lg:block bg-gradient-to-br from-violet-50 to-white p-3 dark:border-white/[0.08] dark:from-transparent dark:to-transparent dark:bg-white/[0.03]">
            <p className="pk-label mb-1 !text-violet-600 dark:!text-violet-300">{t("AI credits")}</p>
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              {t("{n} AI generations left this month", { n: credits.generationsLeft })}
            </p>
            <p className="mt-0.5 text-[10px] text-slate-500">
              {t("{plan} plan · {n} chats today", { plan: planLabel ?? "", n: credits.chatLeft })}
            </p>
            {showUpgrade ? (
              <Link
                href={upgradeHref(plan === "free" ? "growth" : "pro", "sidebar-credits")}
                className="mt-2 inline-flex text-[11px] font-medium text-slate-400 transition hover:text-slate-200"
              >
                {t("View plans")}
              </Link>
            ) : null}
          </div>
        ) : null}

        <div className="hidden border-t border-slate-200 p-3 dark:border-white/[0.08] lg:block">
          {user ? (
            <div className="mb-2 flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[0.06] text-[10px] font-semibold text-slate-200">
                {user.displayName
                  .split(" ")
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()}
              </span>
              <div className="min-w-0 text-xs">
                <p className="truncate font-semibold text-white">{user.displayName}</p>
                <p className="truncate text-slate-400">
                  {roleBadge ? <span className="mr-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-200">{roleBadge}</span> : null}
                  {user.email}
                </p>
              </div>
            </div>
          ) : null}
          <div className="flex gap-2">
            <ThemeToggle />
            <LanguageToggle />
            <button
              type="button"
              onClick={handleLogout}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5 dark:hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              {t("Sign out")}
            </button>
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-200/80 bg-white/85 px-3 py-2.5 backdrop-blur-md dark:border-white/[0.08] dark:bg-guma-navy/90 sm:gap-4 sm:px-4 lg:px-6">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label={t("Open menu")}
            aria-expanded={menuOpen}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-sm font-medium text-slate-700 dark:border-white/10 dark:text-slate-200 lg:hidden"
          >
            <Menu className="h-4 w-4" /> {t("Menu")}
          </button>
          <div className="hidden items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 text-xs font-semibold dark:border-white/[0.08] dark:bg-white/[0.02] sm:flex">
            {slug ? (
              <a
                href="/api/storefront-preview"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-slate-500 hover:text-slate-900 dark:hover:bg-white/[0.04] dark:hover:text-slate-200"
              >
                <Monitor className="h-3.5 w-3.5" />
                {t("Preview")}
              </a>
            ) : null}
            <span className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-slate-900 shadow-sm dark:bg-white/[0.06] dark:text-slate-100 dark:shadow-none">
              <Store className="h-3.5 w-3.5 text-emerald-700 dark:text-slate-400" />
              {t("Dashboard")}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {showUpgrade ? (
              <Link
                href={upgradeHref(plan === "free" ? "growth" : "pro", "topbar")}
                className="hidden items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-700 transition hover:bg-violet-100 dark:border-white/10 dark:bg-transparent dark:text-slate-300 dark:hover:border-white/20 dark:hover:bg-white/[0.04] dark:hover:text-white sm:inline-flex"
              >
                <Gem className="h-3.5 w-3.5" />
                {t("Upgrade")}
              </Link>
            ) : null}
            {slug ? (
              <a
                href="/api/storefront-preview"
                target="_blank"
                rel="noreferrer"
                aria-label={t("Preview your shop draft (opens in a new tab)")}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 transition hover:border-emerald-300 dark:border-white/10 dark:text-slate-200 sm:hidden"
              >
                <Monitor className="h-4 w-4" />
                {t("Preview")}
              </a>
            ) : null}
            {slug ? (
              <a
                href={`${storefrontBase}/${slug}`}
                target="_blank"
                rel="noreferrer"
                aria-label={t("View your shop (opens in a new tab)")}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white sm:min-h-0 transition hover:bg-slate-800 dark:border dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-100 dark:hover:bg-white/[0.1]"
              >
                <Rocket className="h-3.5 w-3.5 opacity-80" />
                <span className="hidden sm:inline">{t("View shop")}</span>
                <ExternalLink className="h-3 w-3 opacity-50" />
              </a>
            ) : null}
            <span className="lg:hidden">
              <LanguageToggle />
            </span>
            <button
              type="button"
              onClick={handleLogout}
              aria-label={t("Sign out")}
              className="grid min-h-[44px] min-w-[44px] place-items-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/5 lg:hidden"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {user && !user.emailVerified && !user.phoneVerified && pathname !== "/onboarding" ? (
          <div className="border-b border-white/[0.08] bg-white/[0.03] px-4 py-2 text-sm text-slate-300 lg:px-6">
            {t("Verify your email to unlock all features.")}{" "}
            <Link href="/onboarding" className="font-medium text-slate-100 underline underline-offset-2">
              {t("Complete setup")}
            </Link>
          </div>
        ) : null}

        <main
          id="main"
          className="guma-console-main flex-1 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-6 lg:px-8 lg:pb-8"
        >
          {visibleTabs.length > 1 ? (
            <nav ref={tabRowRef} aria-label="Section" className="-mx-4 mb-5 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:px-0">
              <ul className="flex min-w-max gap-1 border-b border-slate-200 dark:border-white/10">
                {visibleTabs.map(({ tab, href }) => {
                  const active = tab === here.activeTab;
                  const locked = isLocked(tab);
                  return (
                    <li key={tab.href}>
                      <Link
                        href={href}
                        onClick={(e) => handleTabClick(e, tab)}
                        aria-current={active ? "page" : undefined}
                        className={`-mb-px inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap border-b-2 px-3 text-sm font-semibold transition-colors ${
                          active
                            ? "border-violet-600 text-violet-700 dark:border-violet-400 dark:text-white"
                            : "border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                        }`}
                      >
                        {t(tab.label)}
                        {locked && tab.minPlan ? <PlanTierBadge tier={tab.minPlan} /> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          ) : null}
          {visiblePages.length > 1 ? (
            <nav aria-label="Pages in this tab" className="mb-5">
              <ul className="flex flex-wrap gap-2">
                {visiblePages.map((page) => {
                  const active = page === here.activePage;
                  return (
                    <li key={page.href}>
                      <Link
                        href={page.href}
                        onClick={(e) => handleTabClick(e, page)}
                        aria-current={active ? "page" : undefined}
                        className={`inline-flex min-h-[40px] items-center rounded-full px-3.5 text-sm font-medium transition-colors ${
                          active
                            ? "bg-violet-600 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10"
                        }`}
                      >
                        {t(page.label)}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          ) : null}
          <div className="mb-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="font-display text-[28px] font-bold tracking-tight text-slate-900 dark:text-white">{t(title)}</h1>
              {/* Which GUMA module this page is part of; owners can jump to the module list. */}
              {here.module ? (
                canOpen("/modules") ? (
                  <Link href="/modules" className="pk-chip hover:underline" title={t("See all GUMA modules")}>
                    {here.module}
                  </Link>
                ) : (
                  <span className="pk-chip">{here.module}</span>
                )
              ) : null}
            </div>
            {description ? (
              <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-slate-400">{t(description)}</p>
            ) : null}
          </div>
          {children}
        </main>
      </div>
      </div>

      {bottomNav.length > 0 ? (
        <nav
          aria-label="Quick menu"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md dark:border-white/10 dark:bg-guma-navy/95 lg:hidden"
        >
          <ul className="mx-auto grid max-w-lg grid-cols-5">
            {bottomNav.map((item) => {
              const active = item.id === here.itemId;
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                      active ? "text-violet-700 dark:text-violet-300" : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden />
                    {t(item.label)}
                  </Link>
                </li>
              );
            })}
            <li>
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-expanded={menuOpen}
                className="flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400"
              >
                <Menu className="h-5 w-5" aria-hidden />
                {t("More")}
              </button>
            </li>
          </ul>
        </nav>
      ) : null}
    </div>
  );
}
