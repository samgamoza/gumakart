import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Plus } from "lucide-react";
import { GumaKartLogo } from "@/components/landing/gumakart-logo";
import { LandingFooter } from "@/components/landing/footer";
import { adminUrl } from "@/lib/utils";
import { AuroraBackground } from "./motion/aurora-background";
import { WordRotate } from "./motion/word-rotate";
import { AnimatedList } from "./motion/animated-list";
import { Marquee } from "./motion/marquee";
import { BorderBeam } from "./motion/border-beam";
import { ReviewAskFlow } from "./motion/review-ask-flow";
import { PaymentCheck, ReelToCheckout } from "./ReelAndPayment";
import { GumaOsPrefooter } from "./GumaOsPrefooter";
import { OneLinkStrip } from "./OneLinkStrip";

/*
 * Frontend 5: a two-audience landing (sellers on one side, their buyers on the other).
 * The layout follows a split "two front doors" pattern; every word, number and picture
 * is GumaKart's own. Sample screens say "Sample" on them, and there are no logos,
 * reviews or counts we cannot show.
 */

/** Title and description for this landing, shared by "/" (when it is live) and /frontend5. */
const metaTitle = "GumaKart — Your posts sell. Known on Facebook, TikTok and more.";
const metaDescription = "A shop link for Filipino social sellers. Buyers order in a few taps, no app needed.";
export const twoSidedMetadata: Metadata = {
  title: metaTitle,
  description: metaDescription,
  openGraph: { title: metaTitle, description: metaDescription, type: "website" },
};

const signupHref = `${adminUrl}/signup`;
const loginHref = `${adminUrl}/login`;

const pill =
  "inline-flex min-h-12 items-center justify-center gap-1.5 rounded-full px-6 text-[15px] font-semibold transition-[background-color,box-shadow,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const pillPrimary = `${pill} bg-primary text-primary-foreground shadow-[0_8px_24px_-8px_hsl(160_84%_32%/0.6)] hover:bg-primary/90`;
const pillDark = `${pill} bg-foreground text-background hover:bg-foreground/90`;
const pillOutlineLight = `${pill} border border-foreground/80 text-foreground hover:bg-foreground/5`;
const pillOutlineDark = `${pill} border border-white/40 text-white hover:bg-white/10 focus-visible:ring-offset-[hsl(160_30%_8%)]`;

const label = "text-sm font-semibold text-primary";
const labelOnDark = "text-sm font-semibold text-emerald-300";

function SampleTag({ dark = false }: { dark?: boolean }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
        dark ? "bg-white/10 text-white/70" : "bg-foreground/5 text-muted-foreground"
      }`}
    >
      Sample
    </span>
  );
}

/* 1. Navigation */
function Nav({ homeHref }: { homeHref: string }) {
  return (
    <header className="sticky top-0 z-50 border-b border-border/70 bg-background">
      <div className="mx-auto flex h-[72px] max-w-6xl items-center justify-between gap-4 px-5 sm:px-6">
        <Link href={homeHref} aria-label="GumaKart home" className="inline-flex min-h-11 items-center rounded-sm">
          <GumaKartLogo className="h-8 sm:h-9" />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-8 text-[15px] text-muted-foreground md:flex">
          <a href="#sellers" className="hover:text-foreground">For sellers</a>
          <a href="#buyers" className="hover:text-foreground">For buyers</a>
          <Link href="/pricing" className="hover:text-foreground">Pricing</Link>
        </nav>
        <div className="flex items-center gap-2 sm:gap-4">
          <Link href={loginHref} className="hidden min-h-11 items-center px-2 text-[15px] font-semibold sm:inline-flex">
            Log in
          </Link>
          <Link href={signupHref} className={`${pillDark} min-h-11 px-5`}>
            Start free
          </Link>
        </div>
      </div>
    </header>
  );
}

/* Sample orders for the seller card; they arrive one by one and say "Sample" above them. */
const sampleOrders = [
  { name: "Premium Halo-Halo ×2", how: "GCash", total: "₱298", paid: true },
  { name: "Mango Graham Shake", how: "Cash on delivery", total: "₱119", paid: false },
  { name: "Leche Flan Tub", how: "Maya", total: "₱180", paid: true },
  { name: "Ube Halaya Jar ×3", how: "GCash", total: "₱435", paid: true },
];

/* 2. Hero with two entry cards */
function Hero() {
  return (
    <AuroraBackground className="overflow-hidden">
      <div className="mx-auto max-w-6xl px-5 pb-16 pt-14 sm:px-6 sm:pt-20 lg:pb-20">
        <div className="mx-auto max-w-5xl text-center">
          <h1 className="font-display text-[2.75rem] font-bold leading-[1.02] tracking-tight sm:text-7xl lg:text-[5.5rem]">
            Your posts sell.
            <span className="block text-primary">
              <span className="sr-only">Known on Facebook, TikTok, Instagram and Messenger.</span>
              <span aria-hidden>Known on </span>
              <WordRotate
                wrapperClassName="flex justify-center sm:inline-flex"
                words={["Facebook.", "TikTok.", "Instagram.", "Messenger."]}
              />
            </span>
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground sm:text-xl">
            A shop link for Filipino social sellers. Buyers order in a few taps, no app needed.
          </p>
        </div>

        <div className="mt-12 grid gap-5 lg:mt-14 lg:grid-cols-2">
          {/* Sellers */}
          <div className="relative flex flex-col overflow-hidden rounded-[28px] bg-[linear-gradient(160deg,hsl(160_40%_14%),hsl(160_30%_8%)_60%)] p-7 text-white sm:p-10">
            <p className={labelOnDark}>For sellers</p>
            <h2 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-[2.6rem] sm:leading-tight">
              Open your <span className="text-emerald-300">shop today.</span>
            </h2>
            <p className="mt-3 max-w-md text-base leading-relaxed text-white/75">
              Add products, share one link, and take GCash, Maya or cash on delivery.
            </p>
            <div className="mt-7">
              <Link href={signupHref} className={pillPrimary}>
                Start free <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
            <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-white/60">Today&apos;s orders</p>
                <SampleTag dark />
              </div>
              <AnimatedList className="mt-3 min-h-[13.5rem] text-sm" delay={1500}>
                {sampleOrders.map((o) => (
                  <div
                    key={o.name}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2.5"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{o.name}</span>
                      <span className="text-white/55">{o.how}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-semibold">{o.total}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          o.paid ? "bg-emerald-400/15 text-emerald-300" : "bg-white/10 text-white/80"
                        }`}
                      >
                        {o.paid ? "Paid" : "COD"}
                      </span>
                    </span>
                  </div>
                ))}
              </AnimatedList>
            </div>
          </div>

          {/* Buyers */}
          <div className="relative flex flex-col overflow-hidden rounded-[28px] border border-primary/20 bg-[linear-gradient(160deg,hsl(152_60%_96%),hsl(40_90%_96%))] p-7 sm:p-10">
            <p className={label}>For buyers</p>
            <h2 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-[2.6rem] sm:leading-tight">
              Order in <span className="text-primary">a few taps.</span>
            </h2>
            <p className="mt-3 max-w-md text-base leading-relaxed text-muted-foreground">
              Open the seller&apos;s link, pick what you want, and pay your way.
            </p>
            <div className="mt-7">
              <Link href="/model" className={pillPrimary}>
                See a demo shop <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
            <div className="mt-8 lg:mt-auto rounded-2xl border border-border/70 bg-background p-4 shadow-[0_12px_32px_-16px_hsl(160_30%_8%/0.25)]">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-muted-foreground">Checkout</p>
                <SampleTag />
              </div>
              <div className="mt-3 flex items-center justify-between text-sm">
                <span className="font-semibold">Premium Halo-Halo ×2</span>
                <span className="font-semibold">₱298</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-center text-xs font-semibold sm:grid-cols-4">
                <span className="rounded-lg border-2 border-primary bg-primary/5 py-2 text-primary">GCash</span>
                <span className="rounded-lg border border-border py-2">Maya</span>
                <span className="rounded-lg border border-border py-2">GoTyme</span>
                <span className="rounded-lg border border-border py-2">COD</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AuroraBackground>
  );
}

/* 3. Works-with strip (names only, no logos) */
function WorksWith() {
  const groups = [
    { title: "Share it on", items: ["Facebook", "Instagram", "TikTok", "Messenger"] },
    { title: "Get paid with", items: ["GCash", "Maya", "GoTyme", "Cash on delivery", "Bank transfer"] },
    { title: "Deliver with", items: ["Your own rider", "Pickup", "BayanGo riders (soon)"] },
  ];
  return (
    <section aria-label="Works with" className="border-y border-border/70 bg-muted/30">
      <div className="mx-auto grid max-w-6xl gap-5 py-10 md:px-6">
        {groups.map((g, gi) => (
          <div key={g.title} className="flex min-w-0 flex-col gap-3 md:flex-row md:items-center md:gap-6">
            <p className="shrink-0 px-5 text-sm font-medium text-muted-foreground md:w-28 md:px-0">{g.title}</p>
            <Marquee
              reverse={gi % 2 === 1}
              className="[mask-image:linear-gradient(to_right,transparent,#000_10%,#000_90%,transparent)]"
            >
              {g.items.map((item) => (
                <span
                  key={item}
                  className="whitespace-nowrap rounded-full border border-border bg-background px-4 py-2 text-sm font-semibold"
                >
                  {item}
                </span>
              ))}
            </Marquee>
          </div>
        ))}
      </div>
    </section>
  );
}

/* 4. For sellers (dark) */
function ForSellers() {
  const items: { title: string; body: string; tag?: string }[] = [
    {
      title: "One link for every post.",
      body: "Your shop lives at kart.guma.one/yourshop. Paste it in your bio, posts and replies.",
    },
    {
      title: "GumaPay checks every payment.",
      body: "Buyers pay your GCash, Maya or GoTyme. GumaPay checks their screenshot against the order, no gateway needed. You confirm in one tap.",
      tag: "Rolling out",
    },
    {
      title: "Every order in one place.",
      body: "Orders land in your seller console, not buried in chats. Assign your own rider from the order.",
    },
  ];
  return (
    <section id="sellers" className="scroll-mt-20 bg-[hsl(160_30%_8%)] text-white">
      <div className="mx-auto grid max-w-6xl gap-14 px-5 py-20 sm:px-6 lg:grid-cols-2 lg:gap-16 lg:py-24">
        <div>
          <p className={labelOnDark}>For sellers</p>
          <h2 className="mt-3 font-display text-5xl font-bold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
            Sell from your posts.
            <span className="block text-emerald-300">Skip the chat chaos.</span>
          </h2>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-white/70">
            Buyers stop asking &ldquo;HM po?&rdquo; when the price, stock and checkout are one tap away.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link href={signupHref} className={pillPrimary}>
              Open your shop <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link href="/pricing" className={pillOutlineDark}>
              See pricing
            </Link>
          </div>
        </div>
        <ol className="divide-y divide-white/10 self-center">
          {items.map((item, i) => (
            <li key={item.title} className="py-7 first:pt-0 last:pb-0">
              <p className="font-mono text-sm text-emerald-300">0{i + 1}</p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="text-xl font-semibold">{item.title}</h3>
                {item.tag && (
                  <span className="whitespace-nowrap rounded-full bg-amber-400/15 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                    {item.tag}
                  </span>
                )}
              </div>
              <p className="mt-2 leading-relaxed text-white/65">{item.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* 5. For buyers (light) */
function ForBuyers() {
  const points = [
    { title: "No app to install.", body: "The shop opens in your phone's browser from any link." },
    { title: "No account needed.", body: "Checkout asks for your name, mobile number and address. That's it." },
    { title: "Pay the way you like.", body: "GCash, Maya or cash on delivery, whatever the seller accepts." },
    { title: "Follow your order.", body: "Your order page shows each step, from paid to delivered." },
  ];
  return (
    <section id="buyers" className="scroll-mt-20 bg-background">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 lg:py-24">
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
          <div>
            <p className={label}>For buyers</p>
            <h2 className="mt-3 font-display text-5xl font-bold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
              Buy local.
              <span className="block text-primary">Without the back-and-forth.</span>
            </h2>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-muted-foreground">
              See the price and stock right away, then check out on one page.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link href="/model" className={pillPrimary}>
                Try the demo shop <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
              <Link href="/account" className={pillOutlineLight}>
                My orders
              </Link>
            </div>
          </div>

          <div className="rounded-[28px] border border-primary/15 bg-[linear-gradient(160deg,hsl(152_60%_96%),hsl(40_90%_96%))] p-4 sm:p-6">
            <div className="overflow-hidden rounded-2xl border border-border/70 bg-background shadow-[0_24px_48px_-24px_hsl(160_30%_8%/0.3)]">
              <div className="flex items-center justify-between border-b border-border/70 px-5 py-4">
                <p className="font-semibold">Halo Queen Manila</p>
                <SampleTag />
              </div>
              <ul className="divide-y divide-border/70">
                {[
                  { name: "Premium Halo-Halo", price: "₱149", note: "12 left" },
                  { name: "Mango Graham Shake", price: "₱119", note: "8 left" },
                  { name: "Leche Flan Tub", price: "₱180", note: "Pre-order" },
                ].map((p) => (
                  <li key={p.name} className="flex items-center justify-between gap-3 px-5 py-4">
                    <div>
                      <p className="font-semibold">{p.name}</p>
                      <p className="text-sm text-muted-foreground">{p.note}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold text-primary">{p.price}</span>
                      <span className="grid h-9 w-9 place-items-center rounded-full bg-primary text-primary-foreground">
                        <Plus className="h-4 w-4" aria-hidden />
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="border-t border-border/70 p-4">
                <div className="rounded-xl bg-primary py-3 text-center text-sm font-semibold text-primary-foreground">
                  Checkout
                </div>
              </div>
            </div>
          </div>
        </div>

        <ol className="mt-16 grid gap-x-12 sm:grid-cols-2 lg:mt-20">
          {points.map((p, i) => (
            <li key={p.title} className="flex gap-4 border-b border-border/70 py-7">
              <span className="font-mono text-sm leading-7 text-primary">0{i + 1}</span>
              <div>
                <h3 className="text-xl font-semibold">{p.title}</h3>
                <p className="mt-1.5 leading-relaxed text-muted-foreground">{p.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* 6. Featured: review asks */
function Featured() {
  return (
    <section className="border-t border-border/70 bg-background">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 sm:px-6 lg:grid-cols-2 lg:gap-16 lg:py-24">
        <div>
          <p className={label}>Built in: review asks</p>
          <h2 className="mt-3 font-display text-5xl font-bold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
            Every delivery
            <span className="block text-primary">earns your name.</span>
          </h2>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-muted-foreground">
            After an order is delivered, GumaKart asks the buyer to rate it. Ratings show on your product pages, so the
            next buyer trusts you sooner.
          </p>
          <div className="mt-9">
            <Link href={signupHref} className={pillDark}>
              Start collecting reviews <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </div>

        <div className="rounded-[24px] bg-[hsl(160_30%_8%)] p-6 text-white shadow-[0_32px_64px_-32px_hsl(160_30%_8%/0.6)] sm:p-7">
          <div className="flex items-center justify-between">
            <p className="font-semibold">Order #1043</p>
            <SampleTag dark />
          </div>
          <ReviewAskFlow />
        </div>
      </div>
    </section>
  );
}

/* 7. FAQ (native disclosure, works without scripts) */
const faqs = [
  {
    q: "What is GumaKart?",
    a: "A shop link for Filipino social sellers. You list your products once, share the link on Facebook, Instagram, TikTok or Messenger, and buyers order and pay from their phone.",
  },
  {
    q: "How much does it cost?",
    a: "It's free to start. Paid plans are being priced with our pilot sellers, and we'll tell you before anything changes.",
  },
  {
    q: "Do my buyers need an app or an account?",
    a: "No. The shop opens in the phone's browser, and checkout only asks for a name, mobile number and address.",
  },
  {
    q: "How do I get paid?",
    a: "Buyers pay your own GCash, Maya, GoTyme or other bank account, or pay cash on delivery. You check the proof and confirm the payment in your seller console.",
  },
  {
    q: "How does delivery work?",
    a: "You can offer pickup or delivery. Today you assign your own rider from the order screen. Booking a BayanGo rider on the same order, with the buyer following it to the door, is coming soon.",
  },
  {
    q: "Do I need a website or coding skills?",
    a: "No. Your shop is ready at kart.guma.one/yourshop as soon as you add a product.",
  },
];

function Faq() {
  return (
    <section className="border-t border-border/70 bg-muted/30">
      <div className="mx-auto max-w-3xl px-5 py-20 sm:px-6 lg:py-24">
        <h2 className="text-center font-display text-5xl font-bold tracking-tight sm:text-6xl">
          Common <span className="text-primary">questions.</span>
        </h2>
        <div className="mt-12 border-t border-border">
          {faqs.map((f, i) => (
            <details key={f.q} className="group border-b border-border" open={i === 0}>
              <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-6 py-5 text-lg font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                {f.q}
                <Plus
                  className="h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-45 group-open:text-primary motion-reduce:transition-none"
                  aria-hidden
                />
              </summary>
              <p className="pb-6 pr-10 leading-relaxed text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
        <p className="mt-8 text-center text-muted-foreground">
          More answers in the{" "}
          <Link href="/help" className="font-semibold text-foreground underline underline-offset-4">
            help center
          </Link>
          .
        </p>
      </div>
    </section>
  );
}

/* 8. Closing call to action */
function ClosingCta() {
  return (
    <section className="relative overflow-hidden bg-[hsl(160_30%_8%)] text-white">
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-full bg-[radial-gradient(ellipse_60%_80%_at_50%_120%,hsl(160_84%_32%/0.35),transparent_70%)]"
      />
      <div className="relative mx-auto max-w-4xl px-5 py-24 text-center sm:px-6">
        <h2 className="font-display text-5xl font-bold tracking-tight sm:text-7xl">
          What will you <span className="text-emerald-300">sell next?</span>
        </h2>
        <p className="mx-auto mt-5 max-w-md text-lg text-white/70">Your shop link is a few minutes away.</p>
        <div className="mt-9 flex flex-wrap justify-center gap-3">
          <Link href={signupHref} className={`${pillPrimary} relative`}>
            Start free <ArrowRight className="h-4 w-4" aria-hidden />
            <BorderBeam size={44} duration={4.5} />
          </Link>
          <Link href="/model" className={pillOutlineDark}>
            See a demo shop
          </Link>
        </div>
      </div>
    </section>
  );
}

export function TwoSidedLanding({ homeHref = "/frontend5" }: { homeHref?: string }) {
  return (
    <div className="min-h-screen bg-background font-sans text-foreground">
      <Nav homeHref={homeHref} />
      <main>
        <Hero />
        <WorksWith />
        <OneLinkStrip />
        <ForSellers />
        <ReelToCheckout />
        <ForBuyers />
        <PaymentCheck />
        <Featured />
        <Faq />
        <ClosingCta />
        <GumaOsPrefooter />
      </main>
      <LandingFooter />
    </div>
  );
}
