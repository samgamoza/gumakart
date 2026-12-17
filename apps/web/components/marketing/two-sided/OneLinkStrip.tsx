"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef } from "react";
import { Megaphone, MessageCircle, PackageCheck, Star } from "lucide-react";
import type { ComponentType, SVGProps } from "react";
import { label, StatusTag, type Status } from "./ui";

/*
 * "One link, post to doorstep": the whole GUMA OS loop on one strip, the way guma.one tells it.
 * GumaKart takes the order, GumaPay checks the payment, BayanGo books the rider on the same order,
 * the buyer follows it on the same link, and the review ask closes the loop. GumaChat runs beside
 * it. Every step says honestly where it stands today (matching the product, Dec 2026):
 *  - shop links, checkout, order tracking, review asks: live;
 *  - GumaPay's screenshot check: built, rolling out (needs the AI key on the live site);
 *  - BayanGo rider booking: built, waiting on BayanGo's partner API key (own rider works today);
 *  - GumaChat for buyers and riders: built, waiting on Meta's app review.
 * Steps reveal one after another as the strip scrolls in (CSS, see .gk-reveal in globals.css).
 * Cards are visible by default: only cards still below the screen are hidden, after the page loads,
 * so the strip reads fine with scripts off and nothing on screen flashes. Still for reduced motion.
 */


type Step = {
  app: string;
  title: string;
  body: string;
  status: Status;
  note?: string;
  icon?: string;
  Lucide?: ComponentType<SVGProps<SVGSVGElement>>;
};

const STEPS: Step[] = [
  { app: "Your post", title: "Share one link", body: "In a post, reel, bio or reply.", status: "today", Lucide: Megaphone },
  { app: "GumaKart", title: "Buyer orders", body: "One page on their phone. No app, no account.", status: "today", icon: "/brand/apps/icon-gumakart.webp" },
  { app: "GumaPay", title: "Payment checked", body: "GCash, Maya or GoTyme, matched to the order.", status: "rolling", note: "You confirm in one tap today", icon: "/brand/apps/icon-gumapay.svg" },
  { app: "BayanGo", title: "Rider booked for you", body: "BayanGo first; Lalamove or Grab if it can't.", status: "soon", note: "Your own rider works today", icon: "/brand/apps/icon-bayango.webp" },
  { app: "Same link", title: "Buyer follows it", body: "Paid, packed, on the way, delivered.", status: "today", Lucide: PackageCheck },
  { app: "Review ask", title: "Name gets known", body: "One rating request after delivery.", status: "today", Lucide: Star },
];

function StepIcon({ step }: { step: Step }) {
  if (step.icon) {
    return <img src={step.icon} alt="" width={48} height={48} className="h-12 w-12 rounded-2xl object-contain" draggable={false} />;
  }
  const Icon = step.Lucide ?? MessageCircle;
  return (
    <span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary">
      <Icon className="h-6 w-6" aria-hidden />
    </span>
  );
}

export function OneLinkStrip() {
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!list || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const items = [...list.querySelectorAll<HTMLElement>(".gk-reveal")];
    const below = items.filter((el) => el.getBoundingClientRect().top > window.innerHeight);
    if (!below.length) return;
    below.forEach((el) => el.classList.add("gk-reveal-hidden"));
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          e.target.classList.remove("gk-reveal-hidden");
          io.unobserve(e.target);
        });
      },
      { threshold: 0.3 }
    );
    below.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return (
    <section id="one-link" aria-labelledby="one-link-title" className="scroll-mt-20 bg-background">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 lg:py-24">
        <div className="max-w-3xl">
          <p className={label}>One link, post to doorstep</p>
          <h2 id="one-link-title" className="mt-3 font-display text-5xl font-bold leading-[1.02] tracking-tight sm:text-6xl">
            One link does the whole sale.
          </h2>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted-foreground">
            Order, payment, rider and tracking all happen on the same link, so you and your buyer never switch apps. This is
            GUMA OS, starting from GumaKart.
          </p>
        </div>

        <ol ref={listRef} className="relative mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-6 lg:gap-3">
          {/* The thread that ties the steps into one link (desktop). */}
          <span aria-hidden className="pointer-events-none absolute left-6 right-6 top-[3.25rem] hidden h-px bg-gradient-to-r from-primary/40 via-amber-400/50 to-primary/40 lg:block" />
          {STEPS.map((s, i) => (
            <li
              key={s.title}
              style={{ transitionDelay: `${(i % 3) * 90}ms` }}
              className="gk-reveal relative flex flex-col rounded-2xl border border-border/70 bg-card p-5 shadow-[0_12px_32px_-24px_hsl(160_30%_8%/0.35)]"
            >
              <div className="flex items-center justify-between gap-2">
                <StepIcon step={s} />
                <span className="font-mono text-xs text-muted-foreground">0{i + 1}</span>
              </div>
              <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-emerald-700">{s.app}</p>
              <h3 className="mt-1 text-lg font-semibold leading-snug">{s.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
              <div className="mt-auto pt-4">
                <StatusTag status={s.status} />
                {s.note && <p className="mt-1.5 text-xs text-muted-foreground">{s.note}</p>}
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-border/70 bg-muted/40 p-5 sm:flex-row sm:items-center">
          <img src="/brand/apps/icon-gumachat.svg" alt="" width={40} height={40} className="h-10 w-10 shrink-0" draggable={false} />
          <p className="text-sm leading-relaxed">
            <span className="font-semibold">GumaChat runs alongside.</span>{" "}
            <span className="text-foreground/75">
              Buyers&apos; questions, the rider&apos;s &ldquo;Saan po pick-up?&rdquo; and follow-ups land in one inbox, answered by the AI
              closer when you&apos;re busy.
            </span>
          </p>
          <StatusTag status="soon" className="shrink-0 self-start sm:self-center" />
        </div>
      </div>
    </section>
  );
}
