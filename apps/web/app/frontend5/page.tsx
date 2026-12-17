import type { Metadata } from "next";
import { TwoSidedLanding } from "@/components/marketing/two-sided/TwoSidedLanding";

// Design preview of frontend5 (two audiences: sellers and buyers). Not the live homepage
// and kept out of search until it is chosen.
export const metadata: Metadata = {
  title: "GumaKart — Your posts sell. Now get known for it.",
  description: "A shop link for Filipino social sellers. Buyers order in a few taps, no app needed.",
  robots: { index: false, follow: false },
};

export default function Frontend5Page() {
  return <TwoSidedLanding />;
}
