import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  Blocks,
  Bot,
  Calculator,
  LayoutDashboard,
  LifeBuoy,
  Link2,
  Megaphone,
  MessageCircle,
  Package,
  Settings,
  ShoppingBag,
  Store,
  Truck,
  Users,
} from "lucide-react";
import type { SubscriptionPlan } from "@/lib/plan-access";
import { SETTINGS_SECTIONS } from "@/lib/settings-nav";

/** One existing page. `href` may carry `?tab=` when the page keeps its own filter in the address. */
export interface NavPage {
  label: string;
  href: string;
  minPlan?: SubscriptionPlan;
  /** The GUMA module this page belongs to, shown beside the page title (see /modules). */
  module?: string;
}

/** A tab under a menu entry. A tab with more than one page shows them as a second, smaller row. */
export interface NavTab extends NavPage {
  pages?: NavPage[];
}

export interface DashboardNavItem {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  minPlan?: SubscriptionPlan;
  badge?: "new";
  description?: string;
  /** The pages that belong to this entry. Each keeps its own address, title and permission. */
  tabs?: NavTab[];
  /** Search results only: the entry a tab lives under, shown as "Stock in Products". */
  within?: string;
  /** The GUMA module this entry belongs to, shown beside the page title (see /modules). */
  module?: string;
}

export interface DashboardNavGroup {
  id: string;
  label: string;
  items: DashboardNavItem[];
  collapsible?: boolean;
  defaultOpen?: boolean;
}

/**
 * Seller navigation: one entry per job, 15 in all.
 *   1. Daily work: Home, Orders, Checkout links, Products, Chats, Customers.
 *   2. Delivery, POS and the optional online store.
 *   3. Growing the shop: Marketing and Reports.
 *   4. Connections and the AI helper, then Settings and Help.
 * Pages that used to be their own entries are tabs of the entry they belong to. Nothing moved:
 * every address is unchanged, and staff only see the tabs their role can open (canOpenPage).
 */
export const DASHBOARD_NAV: DashboardNavGroup[] = [
  {
    id: "home",
    label: "",
    items: [
      {
        id: "overview",
        label: "Home",
        href: "/",
        icon: LayoutDashboard,
        description: "What needs you today: orders to confirm, pack and ship.",
      },
      {
        id: "orders",
        label: "Orders",
        href: "/orders",
        icon: ShoppingBag,
        description: "Confirm payments, pack, and ship orders.",
      },
      {
        id: "checkout-links",
        label: "Checkout links",
        href: "/checkout-links",
        icon: Link2,
        description: "Share a one-page checkout in your posts and chats.",
      },
      {
        id: "products",
        label: "Products",
        href: "/products",
        icon: Package,
        description: "Your catalog, photos, prices, stock and categories.",
        tabs: [
          { label: "Products", href: "/products" },
          { label: "Stock", href: "/inventory", module: "GumaPulse" },
          { label: "Categories", href: "/categories" },
        ],
      },
      {
        id: "inbox",
        label: "Chats",
        href: "/inbox",
        icon: MessageCircle,
        description: "Every buyer message in one place: Messenger, Instagram, your online store and WhatsApp.",
        module: "GumaChat",
        tabs: [
          { label: "Messenger & Instagram", href: "/inbox" },
          { label: "Online store chat", href: "/messages" },
          { label: "WhatsApp", href: "/settings/whatsapp-agent" },
        ],
      },
      {
        id: "customers",
        label: "Customers",
        href: "/customers",
        icon: Users,
        description: "Every buyer by phone number, with their orders, reviews and loyalty points.",
        tabs: [
          { label: "Customers", href: "/customers" },
          { label: "Reviews", href: "/reviews" },
          { label: "Suki loyalty", href: "/settings/loyalty" },
        ],
      },
    ],
  },
  {
    id: "fulfill",
    label: "Delivery, POS & store",
    items: [
      {
        id: "deliveries",
        label: "Deliveries",
        href: "/orders?tab=shipping",
        icon: Truck,
        description: "Orders with a rider booked or on the way, parcels and tracking links.",
        module: "BayanGo",
        tabs: [
          { label: "Deliveries", href: "/orders?tab=shipping" },
          { label: "Parcels & tracking", href: "/parcels" },
        ],
      },
      {
        id: "pos",
        label: "POS (in-store)",
        href: "/pos",
        icon: Calculator,
        description: "Sell in-store: cash, GCash, Maya, card; Senior/PWD; shifts.",
      },
      {
        id: "launch",
        label: "Online store",
        href: "/launch",
        icon: Store,
        description: "Optional: a full shop page with your look, search listing, checkout and taxes.",
        tabs: [
          { label: "My shop", href: "/launch/edit" },
          { label: "Store look", href: "/launch" },
          { label: "SEO", href: "/workspace/seo" },
          { label: "Checkout & taxes", href: "/workspace/checkout" },
        ],
      },
    ],
  },
  {
    id: "grow",
    label: "Grow",
    items: [
      {
        id: "marketing",
        label: "Marketing",
        href: "/marketing-studio",
        icon: Megaphone,
        description: "Make photos, videos and captions, schedule posts, message customers and run offers.",
        tabs: [
          // The Studio keeps its own Photos / Video / Copywriter / Posts switcher.
          { label: "Create", href: "/marketing-studio", module: "GumaFlex" },
          { label: "Campaign kit", href: "/workspace/marketing", minPlan: "growth", module: "GumaFlex" },
          { label: "Auto-posting", href: "/workspace/automations", minPlan: "growth", module: "GumaFlex" },
          {
            label: "Send to customers",
            href: "/campaigns",
            pages: [
              { label: "SMS campaigns", href: "/campaigns" },
              { label: "Payday & restock", href: "/campaigns/broadcasts" },
            ],
          },
          {
            label: "Offers",
            href: "/discounts",
            pages: [
              { label: "Discounts", href: "/discounts" },
              { label: "Gift cards", href: "/gift-cards" },
            ],
          },
        ],
      },
      {
        id: "reports",
        label: "Reports",
        href: "/reports",
        icon: BarChart3,
        description: "Sales, profit, top products and buyers, repeat rate, with CSV exports.",
      },
    ],
  },
  {
    id: "connect",
    label: "Connect",
    items: [
      {
        id: "integrations",
        label: "Modules & apps",
        href: "/modules",
        icon: Blocks,
        description: "GUMA modules, payments, couriers, Shopee and Lazada, ad pixels, Zapier and your own tools.",
        tabs: [
          { label: "GUMA modules", href: "/modules" },
          { label: "Apps", href: "/integrations" },
          { label: "Sales channels", href: "/channels" },
          { label: "Tracking pixels", href: "/settings/tracking", minPlan: "growth" },
          { label: "API & webhooks", href: "/developers" },
        ],
      },
      {
        id: "workspace",
        label: "GUMA Workspace",
        href: "/workspace",
        icon: Bot,
        minPlan: "growth",
        description: "Your AI helper: what it prepared for you, waiting for your approval.",
        tabs: [
          { label: "Overview", href: "/workspace" },
          { label: "Approvals", href: "/workspace/approvals" },
        ],
      },
    ],
  },
  {
    id: "support",
    label: "",
    items: [
      {
        id: "help",
        label: "Help",
        href: "/help",
        icon: LifeBuoy,
        description: "Short Taglish how-tos, the status page, and support.",
      },
    ],
  },
];

/* ─── Where am I? ─────────────────────────────────────────────────────────── */

/** 0 = no match. A longer address wins, and an address that names a `?tab=` wins over one that doesn't. */
function matchScore(href: string, pathname: string, tabParam: string | null): number {
  const [path = "/", query] = href.split("?");
  if (path === "/") return pathname === "/" ? 1 : 0;
  if (!(pathname === path || pathname.startsWith(`${path}/`))) return 0;
  if (!query) return path.length;
  return new URLSearchParams(query).get("tab") === tabParam ? path.length + 1000 : 0;
}

export interface NavLocation {
  /** The sidebar entry this page belongs to, or null on a settings page. */
  itemId: string | null;
  /** The settings section this page belongs to, or null outside settings. */
  settingsHref: string | null;
  /** Tabs of that entry or section (empty when it has none). */
  tabs: NavTab[];
  activeTab: NavTab | null;
  /** The pages behind the active tab, when it has more than one. */
  pages: NavPage[];
  activePage: NavPage | null;
  /** The GUMA module the page belongs to: the page's own, else its tab's, else its entry's. */
  module: string | null;
}

const NOWHERE: NavLocation = { itemId: null, settingsHref: null, tabs: [], activeTab: null, pages: [], activePage: null, module: null };

/**
 * Finds the one menu entry (or settings section), tab and page for an address.
 * `tabParam` is the page's own `?tab=` value, which Deliveries shares with Orders.
 */
export function locate(pathname: string, tabParam: string | null): NavLocation {
  let best: NavLocation = NOWHERE;
  let bestScore = 0;
  const consider = (owner: Pick<NavLocation, "itemId" | "settingsHref" | "module">, ownerHref: string, tabs: NavTab[]) => {
    const own = matchScore(ownerHref, pathname, tabParam);
    if (own > bestScore) {
      bestScore = own;
      best = { ...NOWHERE, ...owner, tabs };
    }
    for (const tab of tabs) {
      const pages = tab.pages ?? [];
      for (const page of pages.length ? pages : [tab]) {
        const score = matchScore(page.href, pathname, tabParam);
        if (score > bestScore) {
          bestScore = score;
          best = {
            ...owner,
            tabs,
            activeTab: tab,
            pages: pages.length > 1 ? pages : [],
            activePage: pages.length ? page : null,
            module: page.module ?? tab.module ?? owner.module,
          };
        }
      }
    }
  };
  for (const group of DASHBOARD_NAV) {
    for (const item of group.items) consider({ itemId: item.id, settingsHref: null, module: item.module ?? null }, item.href, item.tabs ?? []);
  }
  for (const section of SETTINGS_SECTIONS) {
    consider({ itemId: null, settingsHref: section.href, module: section.module ?? null }, section.href, section.tabs ?? []);
  }
  // An entry opened at its own address shows its first tab as the current one.
  if (best.tabs.length && !best.activeTab) {
    const first = best.tabs[0]!;
    const pages = first.pages ?? [];
    best = { ...best, activeTab: first, pages: pages.length > 1 ? pages : [], activePage: pages[0] ?? null, module: first.module ?? best.module };
  }
  return best;
}

export function findNavItemByHref(pathname: string): DashboardNavItem | undefined {
  const { itemId } = locate(pathname, null);
  return DASHBOARD_NAV.flatMap((g) => g.items).find((item) => item.id === itemId);
}

/** Every page a seller can look up by name: entries, their tabs and pages, and settings. */
export function allNavDestinations(): DashboardNavItem[] {
  const out: DashboardNavItem[] = [];
  const seen = new Set<string>();
  const add = (r: DashboardNavItem) => {
    const key = `${r.label}|${r.href}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(r);
  };
  for (const item of DASHBOARD_NAV.flatMap((g) => g.items)) {
    add({ id: item.id, label: item.label, href: item.href, icon: item.icon, minPlan: item.minPlan, description: item.description });
    for (const tab of item.tabs ?? []) {
      for (const page of [tab, ...(tab.pages ?? [])]) {
        add({ id: `${item.id}:${page.href}`, label: page.label, within: item.label, href: page.href, icon: item.icon, minPlan: page.minPlan ?? item.minPlan });
      }
    }
  }
  for (const section of SETTINGS_SECTIONS) {
    add({ id: `settings:${section.href}`, label: section.label, within: "Settings", href: section.href, icon: Settings, description: section.description });
    for (const tab of section.tabs ?? []) {
      add({ id: `settings:${tab.href}`, label: tab.label, within: `Settings · ${section.label}`, href: tab.href, icon: Settings });
    }
  }
  return out;
}
