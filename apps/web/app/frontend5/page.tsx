import type { Metadata } from "next";
import { TwoSidedLanding, twoSidedMetadata } from "@/components/marketing/two-sided/TwoSidedLanding";

// Fixed address for frontend5 (two audiences: sellers and buyers), whichever landing "/" shows.
// Kept out of search so it never competes with the homepage.
export const metadata: Metadata = {
  ...twoSidedMetadata,
  robots: { index: false, follow: false },
};

// The Orbit hero is the default (docs/ORBIT-HERO.md). ?hero=cards shows the earlier hero for comparison.
export default async function Frontend5Page({ searchParams }: { searchParams: Promise<{ hero?: string }> }) {
  const { hero } = await searchParams;
  return <TwoSidedLanding hero={hero === "cards" ? "cards" : "orbit"} />;
}
