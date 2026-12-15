import type { NavTab } from "@/lib/dashboard-nav";

export interface SettingsSection {
  href: string;
  label: string;
  icon: string;
  description: string;
  /** Related pages shown as tabs of this section. Each keeps its own address and permission. */
  tabs?: NavTab[];
  /** The GUMA module this section belongs to, shown beside the page title (see /modules). */
  module?: string;
}

/**
 * Settings menu: nine sections. Pages that belong together are tabs of one section
 * (Business + Branches, Delivery + Shipping rates, the three team pages, the two kinds of
 * notifications). Loyalty, WhatsApp and tracking pixels moved next to the work they serve
 * (Customers, Chats, Apps & integrations).
 * Wallet / payouts and KYC are hidden in V1 (payouts are simulated, plan §3.1);
 * their pages still exist for ops.
 */
export const SETTINGS_SECTIONS: SettingsSection[] = [
  {
    href: "/settings/shop",
    label: "Business",
    icon: "🏪",
    description: "Name, category, contact, locale and branches",
    tabs: [
      { label: "Business", href: "/settings/shop" },
      { label: "Branches", href: "/settings/branches" },
    ],
  },
  { href: "/settings/payments", label: "Payments", icon: "💸", description: "GCash / Maya numbers and cash on delivery", module: "GumaPay" },
  {
    href: "/settings/delivery-shipping",
    label: "Delivery",
    icon: "🚚",
    description: "Pickup, fees, couriers and shipping rates",
    tabs: [
      { label: "Delivery", href: "/settings/delivery-shipping" },
      { label: "Shipping rates", href: "/workspace/shipping" },
    ],
  },
  {
    href: "/settings/staff",
    label: "Team",
    icon: "👥",
    description: "Staff and roles, partner access, and who did what",
    tabs: [
      { label: "Staff & roles", href: "/settings/staff" },
      { label: "Partner access", href: "/settings/partner" },
      { label: "Activity", href: "/settings/activity" },
    ],
  },
  { href: "/settings/pos", label: "POS", icon: "🧾", description: "Cashier PINs, VAT, and shift history" },
  {
    href: "/settings/notifications",
    label: "Notifications",
    icon: "🔔",
    description: "Alerts to you, and order texts to your buyers",
    tabs: [
      { label: "Alerts to you", href: "/settings/notifications" },
      { label: "Texts to buyers", href: "/automations" },
    ],
  },
  { href: "/settings/subscription", label: "Plan", icon: "💳", description: "Your Guma One plan" },
  { href: "/settings/account", label: "Password & security", icon: "🔐", description: "Login, password, and account access" },
  { href: "/settings/support", label: "Help & support", icon: "🆘", description: "Contact Guma support" },
];

export function getSettingsSectionTitle(pathname: string): string | null {
  const section = SETTINGS_SECTIONS.find((item) => item.href === pathname);
  return section?.label ?? null;
}
