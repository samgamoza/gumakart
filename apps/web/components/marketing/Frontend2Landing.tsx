import Background from "@/components/marketing/guma/Background";
import ScrollProgress from "@/components/marketing/guma/ScrollProgress";
import Nav from "@/components/marketing/guma/Nav";
import Hero from "@/components/marketing/guma/Hero";
import BeforeAfter from "@/components/marketing/guma/BeforeAfter";
import HowItWorks from "@/components/marketing/guma/HowItWorks";
import BentoGrid from "@/components/marketing/guma/BentoGrid";
import Pricing from "@/components/marketing/guma/Pricing";
import ClosingCTA from "@/components/marketing/guma/ClosingCTA";
import Footer from "@/components/marketing/guma/Footer";

/**
 * frontend2 — the older dark GumaKart landing. Dark theme scoped to `.guma-landing`.
 * The made-up testimonial section (SocialProof) was removed: no invented quotes or counts.
 */
export function Frontend2Landing() {
  return (
    <div className="guma-landing relative min-h-screen">
      <Background />
      <ScrollProgress />
      <Nav />
      <main>
        <Hero />
        <BeforeAfter />
        <HowItWorks />
        <BentoGrid />
        <Pricing />
        <ClosingCTA />
      </main>
      <Footer />
    </div>
  );
}
