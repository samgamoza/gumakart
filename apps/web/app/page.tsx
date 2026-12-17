import type { Metadata } from "next";
import { getActiveLanding } from "@gumakart/db";
import { Frontend1Landing } from "@/components/marketing/Frontend1Landing";
import { Frontend2Landing } from "@/components/marketing/Frontend2Landing";
import { Frontend3Landing } from "@/components/marketing/Frontend3Landing";
import { Frontend4Landing } from "@/components/marketing/Frontend4Landing";
import { TwoSidedLanding, twoSidedMetadata } from "@/components/marketing/two-sided/TwoSidedLanding";

// Which landing the public sees is controlled by the super-admin "active_landing"
// platform setting (Platform admin → Frontends). Read per request so the toggle
// takes effect immediately.
export const dynamic = "force-dynamic";

// The two-audience landing brings its own title; the others keep the site default.
export async function generateMetadata(): Promise<Metadata> {
  return (await getActiveLanding()) === "frontend5" ? twoSidedMetadata : {};
}

export default async function HomePage() {
  const active = await getActiveLanding();
  if (active === "frontend5") return <TwoSidedLanding homeHref="/" />;
  if (active === "frontend4") return <Frontend4Landing />;
  if (active === "frontend3") return <Frontend3Landing />;
  return active === "frontend2" ? <Frontend2Landing /> : <Frontend1Landing />;
}
