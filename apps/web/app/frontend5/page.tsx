import type { Metadata } from "next";
import { TwoSidedLanding, twoSidedMetadata } from "@/components/marketing/two-sided/TwoSidedLanding";

// Fixed address for frontend5 (two audiences: sellers and buyers), whichever landing "/" shows.
// Kept out of search so it never competes with the homepage.
export const metadata: Metadata = {
  ...twoSidedMetadata,
  robots: { index: false, follow: false },
};

export default function Frontend5Page() {
  return <TwoSidedLanding />;
}
