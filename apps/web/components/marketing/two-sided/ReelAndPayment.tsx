import Link from "next/link";
import { ArrowRight, Check, Heart, Link2, MessageCircle, Play, ShieldCheck } from "lucide-react";
import { adminUrl } from "@/lib/utils";
import { AnimatedList } from "./motion/animated-list";

/*
 * Two frontend5 sections: getting from a reel to checkout, and how GCash, Maya and
 * GoTyme payments get confirmed. Every step says whether it works today or is still
 * coming, matching what the product does: shop links and QR codes are live; the
 * "MINE" comment DM waits on Meta's app review; the screenshot check and automatic
 * PayMongo confirmation are rolling out.
 */

const signupHref = `${adminUrl}/signup`;
const pill =
  "inline-flex min-h-12 items-center justify-center gap-1.5 rounded-full px-6 text-[15px] font-semibold transition-[background-color,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

type Status = "today" | "soon" | "rolling";
const STATUS: Record<Status, { text: string; light: string; dark: string }> = {
  today: { text: "Works today", light: "bg-emerald-50 text-emerald-700", dark: "bg-emerald-400/15 text-emerald-300" },
  soon: { text: "Coming soon", light: "bg-slate-100 text-slate-700", dark: "bg-white/10 text-white/75" },
  rolling: { text: "Rolling out", light: "bg-amber-50 text-amber-800", dark: "bg-amber-400/15 text-amber-300" },
};

function StatusTag({ status, dark = false }: { status: Status; dark?: boolean }) {
  const s = STATUS[status];
  return (
    <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${dark ? s.dark : s.light}`}>
      {s.text}
    </span>
  );
}

/* ── From reel to checkout ─────────────────────────────────────────────── */

const reelSteps: { title: string; body: string; status: Status }[] = [
  {
    title: "Post your reel with your link.",
    body: "Copy a product link in your seller console and put it in the caption or your bio. A QR code works on screen too.",
    status: "today",
  },
  {
    title: "Buyers tap and land on checkout.",
    body: "The link opens that product's one-page checkout on their phone. No app, no account.",
    status: "today",
  },
  {
    title: "See which app sold it.",
    body: "Use the TikTok, Instagram or Facebook version of your link, and each sale shows where it came from.",
    status: "today",
  },
  {
    title: "Comment “MINE”, get the link by message.",
    body: "On Facebook and Instagram reels, GumaKart will send the checkout link to buyers who comment. Switching on after Meta's app review.",
    status: "soon",
  },
];

function ReelMock() {
  return (
    <div className="relative mx-auto w-[260px] sm:w-[280px]">
      <div className="relative aspect-[9/16] overflow-hidden rounded-[2rem] bg-[linear-gradient(170deg,hsl(160_60%_22%),hsl(160_30%_8%)_55%,hsl(38_70%_30%))] text-white shadow-[0_32px_64px_-24px_hsl(160_30%_8%/0.55)] ring-8 ring-foreground">
        <span className="absolute left-3 top-3 rounded-full bg-black/40 px-2 py-0.5 text-[11px] font-medium text-white/80">
          Sample
        </span>
        <div className="absolute inset-0 grid place-items-center" aria-hidden>
          <span className="grid h-14 w-14 place-items-center rounded-full bg-white/15 backdrop-blur-sm">
            <Play className="h-6 w-6 translate-x-0.5" />
          </span>
        </div>
        <div className="absolute right-3 top-1/2 flex -translate-y-1/2 flex-col items-center gap-4 text-xs" aria-hidden>
          <Heart className="h-6 w-6" />
          <MessageCircle className="h-6 w-6" />
        </div>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-4 pt-16">
          <p className="text-sm font-semibold">@haloqueenmanila</p>
          <p className="mt-1 text-[13px] leading-snug text-white/85">Bagong labas: Premium Halo-Halo, ₱149 lang. Order na!</p>
          <span className="relative mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[13px] font-semibold text-foreground">
            <span className="absolute -inset-1 animate-ping rounded-full bg-white/40 motion-reduce:hidden" aria-hidden />
            <Link2 className="relative h-3.5 w-3.5 text-primary" aria-hidden />
            <span className="relative">kart.guma.one/haloqueen</span>
          </span>
        </div>
      </div>
      <div className="absolute -bottom-5 -right-4 flex items-center gap-2 rounded-2xl border border-border bg-background px-3 py-2 text-sm shadow-lg sm:-right-10">
        <MessageCircle className="h-4 w-4 text-primary" aria-hidden />
        <span className="font-semibold">MINE po!</span>
        <StatusTag status="soon" />
      </div>
    </div>
  );
}

export function ReelToCheckout() {
  return (
    <section id="reels" className="scroll-mt-20 border-t border-border/70 bg-muted/30">
      <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 py-20 sm:px-6 lg:grid-cols-[1fr_1.1fr] lg:gap-16 lg:py-24">
        <ReelMock />
        <div>
          <p className="text-sm font-semibold text-primary">From reel to checkout</p>
          <h2 className="mt-3 font-display text-5xl font-bold leading-[1.02] tracking-tight sm:text-6xl">
            They watch.
            <span className="block text-primary">They tap. They buy.</span>
          </h2>
          <ol className="mt-10 divide-y divide-border/70">
            {reelSteps.map((s, i) => (
              <li key={s.title} className="flex gap-4 py-5 first:pt-0">
                <span className="font-mono text-sm leading-7 text-primary">0{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h3 className="text-lg font-semibold">{s.title}</h3>
                    <StatusTag status={s.status} />
                  </div>
                  <p className="mt-1.5 leading-relaxed text-muted-foreground">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/* ── Payment check ─────────────────────────────────────────────────────── */

const proofChecks = [
  { label: "Amount", value: "₱298, matches the order" },
  { label: "Sent to", value: "Your GCash ending 4321" },
  { label: "Reference", value: "Not used on another order" },
  { label: "Screenshot", value: "No signs of editing" },
];

export function PaymentCheck() {
  return (
    <section id="payments" className="scroll-mt-20 bg-[hsl(160_30%_8%)] text-white">
      <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 py-20 sm:px-6 lg:grid-cols-2 lg:gap-16 lg:py-24">
        <div>
          <p className="text-sm font-semibold text-emerald-300">Getting paid</p>
          <h2 className="mt-3 font-display text-5xl font-bold leading-[1.02] tracking-tight sm:text-6xl">
            GCash, Maya, GoTyme.
            <span className="block text-emerald-300">Confirmed in one tap.</span>
          </h2>
          <ul className="mt-10 space-y-6">
            <li>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="text-lg font-semibold">Buyers pay you directly.</h3>
                <StatusTag status="today" dark />
              </div>
              <p className="mt-1.5 leading-relaxed text-white/65">
                Into your own GCash, Maya or GoTyme account, then they send the reference number or a screenshot. You
                confirm in one tap. Cash on delivery works too.
              </p>
            </li>
            <li>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="text-lg font-semibold">GumaPay checks every screenshot.</h3>
                <StatusTag status="rolling" dark />
              </div>
              <p className="mt-1.5 leading-relaxed text-white/65">
                GumaPay reads the buyer&apos;s screenshot and matches the amount, reference number and the account it was
                sent to against your GCash, Maya or GoTyme and the order. No payment gateway needed. You still make the
                call.
              </p>
            </li>
            <li>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="text-lg font-semibold">Online payments confirm themselves.</h3>
                <StatusTag status="rolling" dark />
              </div>
              <p className="mt-1.5 leading-relaxed text-white/65">
                When buyers pay GCash or Maya online through PayMongo, the order is marked paid the moment the amount
                matches.
              </p>
            </li>
          </ul>
          <div className="mt-10">
            <Link href={signupHref} className={`${pill} bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-offset-[hsl(160_30%_8%)]`}>
              Set up your payments <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </div>

        <div className="rounded-[24px] border border-white/10 bg-white/[0.04] p-6 sm:p-7">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-semibold">GumaPay check · Order #1042</p>
              <p className="text-sm text-white/55">GCash screenshot from the buyer</p>
            </div>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/70">Sample</span>
          </div>
          <AnimatedList className="mt-5 min-h-[15rem]" delay={900}>
            {proofChecks.map((c) => (
              <div key={c.label} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-emerald-300">
                  <Check className="h-4 w-4" aria-hidden />
                </span>
                <span className="min-w-0 text-sm">
                  <span className="block text-white/55">{c.label}</span>
                  <span className="font-semibold">{c.value}</span>
                </span>
              </div>
            ))}
          </AnimatedList>
          <div className="mt-5 flex items-center justify-between gap-3 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground">
            <span className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" aria-hidden /> Confirm payment
            </span>
            <span>₱298</span>
          </div>
        </div>
      </div>
    </section>
  );
}
