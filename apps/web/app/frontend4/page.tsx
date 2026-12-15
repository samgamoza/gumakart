import { Frontend4Landing } from "@/components/marketing/Frontend4Landing";

// Explicit preview of frontend4 (Guma One), regardless of the active-landing toggle.
export const metadata = {
  title: "Guma One — One app. Every sale.",
  description:
    "The AI commerce OS for Filipino sellers: chat, checkout, GCash/Maya/COD, delivery and POS in one place. Human-led AI.",
};

export default function Frontend4Page() {
  return <Frontend4Landing />;
}
