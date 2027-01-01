import { OrbitHero } from "@/components/ui/orbit-cards-hero";
import { adminUrl } from "@/lib/utils";

/*
 * The Orbit hero with GumaKart's own words (docs/ORBIT-HERO.md). Desktop only: it is a fixed stage
 * scaled to the screen, so on phones the landing shows its normal headline instead.
 * Every line says something the product does today; there are no user counts or faces of "customers".
 * The product pictures on the ring are the sample photos in /public/products.
 */
export function OrbitHeroSection() {
  return (
    <div className="hidden bg-[#fbfaf7] lg:block">
      <div className="mx-auto max-w-[1520px]">
        <OrbitHero
          titleLine1="Your posts sell."
          titleLine2="Wherever you post."
          subtitle={["A shop link for Filipino social sellers.", "Buyers order in a few taps, no app needed."]}
          primary={{ label: "Start free", href: `${adminUrl}/signup` }}
          secondary={{ label: "See a demo shop", href: "/model" }}
          cards={[
            { title: "Shop link", note: "One link for every post." },
            { title: "Orders", note: "All in one place." },
            { title: "Payments", note: "GCash, Maya or COD." },
            { title: "Riders", note: "Book a rider." },
            { title: "Buyers", note: "No app needed." },
            { title: "Track", note: "Every step." },
          ]}
          noteLeft={{ title: ["One link", "for every post."], body: ["Facebook, TikTok,", "Instagram, Messenger."] }}
          noteRight={{ chips: ["GCash", "Maya", "COD"], title: ["Buyers pay", "their way."], body: ["GCash, Maya or", "cash on delivery."] }}
          badge="SELL WHERE YOU POST • GUMAKART —"
          cornerLeft={["Works with Facebook, TikTok,", "Instagram and Messenger."]}
          cornerRight={["No app needed.", "Just your link."]}
          portrait="/landing/orbit/portrait.webp"
          tiles={["/products/sneakers.png", "/products/skincare.png", "/products/mug.png"]}
          haze="/landing/orbit/haze.webp"
          accent="hsl(160 84% 26%)"
        />
      </div>
    </div>
  );
}
