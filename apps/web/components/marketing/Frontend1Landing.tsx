import { LandingCta, LandingPricing } from "@/components/landing/pricing";
import { LandingFooter } from "@/components/landing/footer";
import { LandingFeatures, LandingHowItWorks } from "@/components/landing/features";
import { LandingComparison } from "@/components/landing/comparison";
import { LandingHero, LandingMarquee } from "@/components/landing/hero";
import { LandingNav } from "@/components/landing/navbar";

/* Plain facts about the product, not results: GumaKart has no published merchant numbers yet. */
const stats = [
  { value: "₱0", label: "To start" },
  { value: "GCash · Maya", label: "Plus cash on delivery" },
  { value: "Taglish", label: "Written the way you sell" },
  { value: "Phone-first", label: "Run it all from your phone" },
];

/**
 * frontend1 — the GumaKart marketing landing.
 * No testimonials, seller counts or result numbers until real pilot merchants agree to be quoted.
 */
export function Frontend1Landing() {
  return (
    <div className="min-h-screen">
      <LandingNav />
      <main>
        <LandingHero />
        <LandingMarquee />
        <section className="bg-background py-12">
          <div className="mx-auto grid max-w-4xl grid-cols-2 gap-x-8 gap-y-10 px-4 text-center sm:grid-cols-4 sm:divide-x sm:divide-border/60 sm:px-6">
            {stats.map((stat) => (
              <div key={stat.label} className="px-2">
                <p className="font-display text-2xl font-extrabold text-gradient sm:text-3xl">
                  {stat.value}
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground sm:text-sm">{stat.label}</p>
              </div>
            ))}
          </div>
        </section>
        <LandingComparison />
        <LandingFeatures />
        <LandingHowItWorks />
        <LandingPricing />
        <LandingCta />
      </main>
      <LandingFooter />
    </div>
  );
}
