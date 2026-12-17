import Link from "next/link";
import { ArrowRight, Check, ShieldCheck, Sparkles } from "lucide-react";
import { PUBLIC_PLANS } from "@gumakart/plans";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { adminUrl } from "@/lib/utils";

/*
 * Paid plans can't be bought yet: NEXT_PUBLIC_PLAN_BILLING_ENABLED is off in production, and
 * guma.one says paid tools are priced with pilot merchants. Until billing is switched on this
 * page shows the same: free to start, each paid plan's price set with the pilot and shown
 * before anyone pays. When billing is on, the prices from @gumakart/plans appear again.
 */
const BILLING_ON = process.env.NEXT_PUBLIC_PLAN_BILLING_ENABLED === "true";
const plans = PUBLIC_PLANS.map((plan) => {
  const free = plan.priceMonthly === 0;
  return {
    id: plan.id,
    name: plan.name,
    price: free ? "Free" : BILLING_ON ? `₱${plan.priceMonthly.toLocaleString("en-PH")}` : "Priced with the pilot",
    period: free ? "to start" : BILLING_ON ? "/month" : "",
    desc: plan.tagline,
    features: plan.features,
    cta: free ? "Start free" : BILLING_ON ? `Get ${plan.name}` : "Start free, upgrade later",
    href: free || !BILLING_ON ? `${adminUrl}/signup` : `${adminUrl}/signup?plan=${plan.id}`,
    highlighted: BILLING_ON ? plan.highlighted : free,
  };
});

export function LandingPricing() {
  return (
    <section id="pricing" className="py-16 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Pricing</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">
            Start free. Add more when it pays.
          </h2>
          <p className="mt-4 text-muted-foreground">
            {BILLING_ON
              ? "No setup fees. No per-order fee on cash on delivery or payments sent straight to your own GCash or Maya. Online payments collected through GumaKart carry a small fee."
              : "GumaKart is free to start. Paid plans are being priced with pilot sellers in Central Luzon, and each one shows its price before you switch it on. No setup fees, and no per-order fee on cash on delivery or payments sent straight to your own GCash or Maya."}
          </p>
        </div>


        <p className="mt-8 text-center text-xs text-muted-foreground md:hidden">Swipe to see all {plans.length} plans</p>
        <div className="-mx-4 mt-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-6 pt-2 [scrollbar-width:none] md:mx-0 md:mt-14 md:grid md:grid-cols-2 md:items-start md:gap-6 md:overflow-visible md:px-0 md:pb-0 lg:grid-cols-4 [&::-webkit-scrollbar]:hidden">
          {plans.map((plan) => (
            <Card
              key={plan.id}
              className={`relative w-[82%] shrink-0 snap-center overflow-hidden border-border/60 transition md:w-auto ${
                plan.highlighted
                  ? "border-primary/40 shadow-2xl shadow-primary/15 ring-1 ring-primary/25 lg:-mt-4 lg:mb-[-1rem] lg:scale-[1.03]"
                  : "hover:-translate-y-1 hover:shadow-lg"
              }`}
            >
              {plan.highlighted && (
                <>
                  <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-emerald-500 via-teal-500 to-amber-500" />
                  <Badge className="absolute right-4 top-4 gap-1">
                    <Sparkles className="h-3 w-3" />
                    {BILLING_ON ? "Most popular" : "Start here"}
                  </Badge>
                </>
              )}
              <CardHeader>
                <CardTitle>{plan.name}</CardTitle>
                <CardDescription>{plan.desc}</CardDescription>
                <div className="pt-2">
                  <span
                    className={`font-display font-bold ${plan.price.length > 8 ? "text-2xl" : "text-4xl"} ${
                      plan.highlighted ? "text-gradient" : ""
                    }`}
                  >
                    {plan.price}
                  </span>
                  {plan.period && <span className="ml-1 text-muted-foreground">{plan.period}</span>}
                </div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2.5">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-center gap-2 text-sm">
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                          plan.highlighted ? "bg-primary/10" : "bg-muted"
                        }`}
                      >
                        <Check className="h-3 w-3 text-primary" />
                      </span>
                      {f}
                    </li>
                  ))}
                </ul>
                <Link href={plan.href} className="mt-6 block">
                  <Button
                    variant={plan.highlighted ? "default" : "secondary"}
                    className="h-12 w-full"
                  >
                    {plan.cta}
                    {plan.highlighted && <ArrowRight className="h-4 w-4" />}
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>

        <p className="mt-10 flex items-center justify-center gap-2 text-center text-xs text-muted-foreground">
          <ShieldCheck className="h-4 w-4 text-primary" />
          {BILLING_ON ? "Cancel anytime · " : ""}Payments through licensed partners · Your customers stay yours
        </p>
      </div>
    </section>
  );
}

export function LandingCta() {
  return (
    <section className="py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="relative overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-emerald-600 via-teal-600 to-emerald-800 px-6 py-16 text-center shadow-2xl shadow-emerald-900/30 sm:px-12 sm:py-20">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.18),transparent_50%)]" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_90%,rgba(251,191,36,0.15),transparent_45%)]" />
          <div
            className="absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                "linear-gradient(to right, white 1px, transparent 1px), linear-gradient(to bottom, white 1px, transparent 1px)",
              backgroundSize: "40px 40px",
            }}
          />

          <div className="relative">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-xs font-semibold text-white backdrop-blur">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping motion-reduce:animate-none rounded-full bg-amber-300 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-400" />
              </span>
              Free plan · No credit card
            </span>
            <h2 className="mx-auto mt-6 max-w-2xl font-display text-3xl font-bold text-white sm:text-5xl sm:leading-[1.1]">
              Your next customer is already scrolling.
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-emerald-50/90">
              Give them somewhere to tap. Set up your GumaKart shop from your phone and send your
              first checkout link today.
            </p>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link href="/model">
                <Button size="xl" variant="white">
                  Launch demo shop
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link href={`${adminUrl}/signup`}>
                <Button
                  size="xl"
                  variant="outline"
                  className="border-white/30 bg-white/10 text-white hover:border-white/50 hover:bg-white/20 hover:text-white"
                >
                  Start free
                </Button>
              </Link>
            </div>
            <p className="mt-7 text-xs text-emerald-100/70">
              Free to start · GCash, Maya &amp; COD · No credit card
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
