import Link from "next/link";
import { body, display } from "@/components/marketing/guma-one/fonts";
import { ArrowRight, ArrowUpRight, Check, UserCheck, X } from "lucide-react";
import { GumaLogo } from "@gumakart/ui";
import { LiveFlow } from "@/components/marketing/guma-one/LiveFlow";
import { Reveal } from "@/components/marketing/guma-one/Reveal";
import { CountUp, Parallax, ScrollProgress } from "@/components/marketing/guma-one/Motion";
import { ParticleField } from "@/components/marketing/guma-one/ParticleField";
import { adminUrl } from "@/lib/utils";

/**
 * frontend4 — "Guma One": the revolution landing.
 * Structure borrowed from enterprise product sites (bold single-message hero with the product as
 * the visual, a launch ticker, numbered modules, a "how easy" block, two ways to start).
 * Copy rule: only what Guma One does today. No invented user counts, sales or testimonials.
 */


const NAV = [
  { label: "Platform", href: "#platform" },
  { label: "How it works", href: "#how" },
  { label: "Human-led AI", href: "#human-led" },
  { label: "Pricing", href: "/pricing" },
];

const LAUNCHES = [
  "NEW — AI checkout links check stock before they're sent",
  "NEW — Parcel tracking: waybills and a public tracking link",
  "NEW — Payment screenshot pre-check. You still confirm.",
  "NEW — Customer segments and payday broadcasts",
  "LIVE — Cloud POS that keeps selling offline",
];

const MODULES = [
  {
    n: "01",
    name: "Kart",
    line: "Your shop, one link.",
    body: "A branded mobile store and per-post checkout links. Guest checkout, no app to install.",
  },
  {
    n: "02",
    name: "Chat",
    line: "Replies that close.",
    body: "One inbox for Messenger and Instagram. The AI answers with real prices and real stock, and hands off when it should.",
  },
  {
    n: "03",
    name: "Pay",
    line: "GCash, Maya, COD.",
    body: "Buyers attach their receipt, the AI pre-checks it, you confirm in one tap. Cards and e-wallets via PayMongo when approved.",
  },
  {
    n: "04",
    name: "Ship",
    line: "Quotes to doorstep.",
    body: "Delivery fees at checkout, rider booking from the order, waybills and a tracking link your buyer can open.",
  },
  {
    n: "05",
    name: "Store",
    line: "A POS that stays on.",
    body: "Shifts, split tender, Senior/PWD discount, receipts and returns. Works offline and syncs when the signal is back.",
  },
  {
    n: "06",
    name: "Grow",
    line: "Marketing on autopilot, with you at the wheel.",
    body: "AI product copy, customer segments, payday broadcasts and review requests. Nothing goes out without your rules.",
  },
];

const AI_DOES = [
  "Drafts the reply to “HM po?”",
  "Checks stock before sending a link",
  "Pre-checks payment screenshots",
  "Writes product copy and broadcasts",
  "Flags orders that need a follow-up",
];

const YOU_DECIDE = [
  "Your prices, discounts and rules",
  "Which payments count as paid",
  "Wholesale and special requests",
  "Who gets which broadcast",
  "When to step into any chat",
];

const WORKS_WITH = ["GCash", "Maya", "QRPh", "COD", "PayMongo", "Lalamove", "Grab", "BayanGo", "Messenger", "Instagram", "Facebook", "TikTok"];

function Eyebrow({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <p
      className={`font-mono text-[11px] uppercase tracking-[0.22em] ${dark ? "text-emerald-400" : "text-emerald-700"}`}
    >
      {children}
    </p>
  );
}

export function Frontend4Landing() {
  const signup = `${adminUrl}/signup`;
  return (
    <div className={`${display.variable} ${body.variable} g1-root min-h-screen bg-[#f3f4f1] text-[#0a0f0c] antialiased`}>
      <style>{`
        @keyframes g1-ticker { from { transform: translateX(0) } to { transform: translateX(-50%) } }
        .g1-ticker { animation: g1-ticker 38s linear infinite; }
        /* Masked line reveal: each .g1-line clips a span that rises into place. */
        .g1-line { display: block; overflow: hidden; padding-bottom: .04em; margin-bottom: -.04em; }
        .g1-line > span { display: block; transform: translateY(110%); transition: transform 1.1s cubic-bezier(.16,1,.3,1); }
        .g1-hero .g1-line > span { animation: g1-rise 1.1s cubic-bezier(.16,1,.3,1) both; animation-delay: calc(var(--i, 0) * 110ms + 150ms); transform: none; }
        .g1-reveal[data-seen] .g1-line > span { transform: none; transition-delay: calc(var(--i, 0) * 110ms); }
        @keyframes g1-rise { from { transform: translateY(110%); } to { transform: none; } }
        /* Staggered fade-up for hero copy. */
        .g1-in { animation: g1-fade .9s cubic-bezier(.16,1,.3,1) both; animation-delay: var(--d, 0ms); }
        @keyframes g1-fade { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }
        /* Cards inside a revealed block arrive one after another. */
        .g1-stagger > * { opacity: 0; transform: translateY(28px); transition: opacity .8s cubic-bezier(.16,1,.3,1), transform .8s cubic-bezier(.16,1,.3,1), background-color .3s; }
        .g1-reveal[data-seen] .g1-stagger > * { opacity: 1; transform: none; }
        ${Array.from({ length: 12 }, (_, i) => i + 1).map((n) => `.g1-reveal[data-seen] .g1-stagger > *:nth-child(${n}) { transition-delay: ${n * 90}ms, ${n * 90}ms, 0ms; }`).join("\n        ")}
        /* Slow drifting grid and breathing glow behind the hero. */
        @keyframes g1-drift { to { background-position: 72px 72px, 72px 72px; } }
        .g1-grid { animation: g1-drift 14s linear infinite; }
        @keyframes g1-breathe { 0%,100% { opacity: .7; transform: scale(1); } 50% { opacity: 1; transform: scale(1.08); } }
        .g1-glow { animation: g1-breathe 9s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .g1-ticker, .g1-grid, .g1-glow, .g1-in, .g1-hero .g1-line > span { animation: none; }
          .g1-line > span, .g1-stagger > * { transform: none; opacity: 1; transition: none; }
        }
        .g1-root { font-family: var(--g1-body), system-ui, sans-serif; }
        .g1-root .font-display { font-family: var(--g1-display), system-ui, sans-serif; font-feature-settings: "ss01"; }
        .g1-root a:focus-visible { outline: 2px solid #34d399; outline-offset: 3px; border-radius: 6px; }
        html:has(.g1-root) { scroll-behavior: smooth; }
      `}</style>

      <ScrollProgress />

      {/* ─── Hero (dark) ─── */}
      <section className="g1-hero relative overflow-hidden bg-[#06100b] text-white">
        <div
          aria-hidden
          className="g1-grid pointer-events-none absolute inset-0 opacity-[0.18] [background-image:linear-gradient(rgba(255,255,255,.12)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.12)_1px,transparent_1px)] [background-size:72px_72px] [mask-image:radial-gradient(ellipse_at_70%_40%,black,transparent_75%)]"
        />
        <div
          aria-hidden
          className="g1-glow pointer-events-none absolute -right-40 top-10 h-[620px] w-[620px] rounded-full bg-emerald-500/25 blur-[140px]"
        />

        <header className="relative mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
          <Link href="/frontend4" className="outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#06100b] flex items-center gap-2">
            <GumaLogo on="dark" className="h-8" />
          </Link>
          <nav className="hidden items-center gap-8 md:flex">
            {NAV.map((n) => (
              <a key={n.label} href={n.href} className="outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#06100b] font-mono text-[11px] uppercase tracking-[0.18em] text-white/60 transition hover:text-white">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link href={`${adminUrl}/login`} className="hidden px-3 py-2 text-sm text-white/70 hover:text-white sm:block">
              Log in
            </Link>
            <Link
              href={signup}
              className="rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-[#06100b] transition hover:bg-emerald-400"
            >
              Start free
            </Link>
            <details className="group relative md:hidden">
              <summary className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-md border border-white/20 [&::-webkit-details-marker]:hidden" aria-label="Menu">
                <span className="relative block h-3 w-4">
                  <span className="absolute inset-x-0 top-0 h-px bg-white transition group-open:top-1.5 group-open:rotate-45" />
                  <span className="absolute inset-x-0 bottom-0 h-px bg-white transition group-open:bottom-1.5 group-open:-rotate-45" />
                </span>
              </summary>
              <nav className="absolute right-0 top-11 z-20 w-56 rounded-lg border border-white/10 bg-[#0b1a13] p-2 shadow-2xl">
                {NAV.map((n) => (
                  <a key={n.label} href={n.href} className="block rounded px-3 py-2.5 font-mono text-[11px] uppercase tracking-[0.18em] text-white/70 hover:bg-white/5 hover:text-white">
                    {n.label}
                  </a>
                ))}
                <Link href={`${adminUrl}/login`} className="block rounded px-3 py-2.5 font-mono text-[11px] uppercase tracking-[0.18em] text-white/70 hover:bg-white/5 hover:text-white">
                  Log in
                </Link>
              </nav>
            </details>
          </div>
        </header>

        <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-10 sm:px-8 lg:grid-cols-[1.25fr_1fr] lg:pb-28 lg:pt-16">
          <div>
            <div className="g1-in">
            <Eyebrow dark>
              <span className="hidden sm:inline">Guma One / </span>The AI commerce OS for PH sellers
            </Eyebrow>
            </div>
            <h1 className="mt-6 font-display text-[2.75rem] font-medium leading-[1] tracking-[-0.035em] sm:text-6xl lg:text-[4.5rem] xl:text-[5rem]">
              <span className="g1-line" style={{ "--i": 0 } as React.CSSProperties}><span>One app.</span></span>
              <span className="g1-line" style={{ "--i": 1 } as React.CSSProperties}><span>Every sale.</span></span>
              <span className="g1-line font-normal text-emerald-400" style={{ "--i": 2 } as React.CSSProperties}><span>Zero PMs lost.</span></span>
            </h1>
            <p className="g1-in mt-8 max-w-xl text-[1.0625rem] leading-relaxed text-white/65 sm:text-lg" style={{ "--d": "550ms" } as React.CSSProperties}>
              From the first “HM po?” to the parcel at the door: chat, checkout, payment, delivery and your
              store counter, run from one place.
            </p>

            <div style={{ "--d": "680ms" } as React.CSSProperties} className="g1-in mt-6 flex max-w-xl items-start gap-3 border-l-2 border-emerald-500 pl-4">
              <UserCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" aria-hidden />
              <p className="text-base leading-snug">
                <strong className="font-display font-semibold">Human-led AI.</strong>{" "}
                <span className="text-white/60">The AI does the busywork, you make the calls.</span>
              </p>
            </div>

            <div className="g1-in mt-10 flex flex-col gap-3 sm:flex-row" style={{ "--d": "800ms" } as React.CSSProperties}>
              <Link
                href={signup}
                className="group inline-flex items-center justify-center gap-2 rounded-md bg-emerald-500 px-7 py-4 text-base font-semibold text-[#06100b] transition hover:bg-emerald-400"
              >
                Start free <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
              </Link>
              <Link
                href="/model"
                className="inline-flex items-center justify-center gap-2 rounded-md border border-white/20 px-7 py-4 text-base font-semibold text-white transition hover:border-white/50"
              >
                See a live shop <ArrowUpRight className="h-4 w-4" />
              </Link>
            </div>
            <p className="g1-in mt-5 font-mono text-[11px] uppercase tracking-[0.18em] text-white/40" style={{ "--d": "920ms" } as React.CSSProperties}>
              Free to start · No credit card · Taglish-ready
            </p>
          </div>

          <div className="g1-in" style={{ "--d": "300ms" } as React.CSSProperties}>
            <Parallax>
              <LiveFlow />
            </Parallax>
          </div>
        </div>

        {/* Launch ticker */}
        <div className="relative border-t border-white/10 bg-black/30">
          <div className="mx-auto flex max-w-7xl items-center">
            <span className="z-10 shrink-0 bg-emerald-500 px-4 py-3 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-[#06100b]">
              Shipping now
            </span>
            <div className="overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_6%,black_94%,transparent)]">
              <div className="g1-ticker flex w-max">
                {[...LAUNCHES, ...LAUNCHES].map((t, i) => (
                  <span key={i} className="whitespace-nowrap px-8 py-3 font-mono text-[12px] uppercase tracking-[0.12em] text-white/70">
                    {t}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── Platform modules ─── */}
      <section id="platform" className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <Reveal>
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:items-end">
          <div>
            <Eyebrow>The platform</Eyebrow>
            <h2 className="mt-4 font-display text-[2.4rem] font-medium leading-[1.02] tracking-[-0.03em] sm:text-5xl lg:text-[3.5rem]">
              <span className="g1-line" style={{ "--i": 0 } as React.CSSProperties}><span>Six tools.</span></span>
              <span className="g1-line" style={{ "--i": 1 } as React.CSSProperties}><span>One login.</span></span>
            </h2>
          </div>
          <p className="max-w-xl text-lg leading-relaxed text-neutral-600">
            Most sellers juggle a chat app, a spreadsheet, a payment app, a courier app and a notebook.
            Guma One replaces the juggling, and every part shares the same products, stock and customers.
          </p>
        </div>

        <div className="g1-stagger mt-16 grid border-l border-t border-black/15 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map((m) => (
            <Link
              key={m.n}
              href={`/platform/${m.name.toLowerCase()}`}
              className="group relative block border-b border-r border-black/15 p-7 transition hover:bg-white sm:p-9"
            >
              <div className="flex items-baseline justify-between">
                <span className="font-mono text-xs text-neutral-400"><CountUp to={Number(m.n)} /></span>
                <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-emerald-700">{m.name}</span>
              </div>
              <h3 className="mt-14 font-display text-[1.4rem] font-medium leading-snug tracking-[-0.02em]">{m.line}</h3>
              <p className="mt-3 text-[15px] leading-relaxed text-neutral-600">{m.body}</p>
              <span className="mt-6 inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-neutral-400 transition group-hover:text-emerald-700">
                Explore {m.name} <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
              </span>
              <span className="absolute bottom-0 left-0 h-[3px] w-0 bg-emerald-500 transition-all duration-300 group-hover:w-full" />
            </Link>
          ))}
        </div>
        </Reveal>
      </section>

      {/* ─── How easy (terminal-style) ─── */}
      <section id="how" className="bg-[#06100b] text-white">
        <Reveal>
        <div className="mx-auto grid max-w-7xl gap-14 px-5 py-24 sm:px-8 lg:grid-cols-2 lg:items-center lg:py-32">
          <div>
            <Eyebrow dark>How it works</Eyebrow>
            <h2 className="mt-4 font-display text-[2.4rem] font-medium leading-[1.02] tracking-[-0.03em] sm:text-5xl lg:text-[3.5rem]">
              <span className="g1-line" style={{ "--i": 0 } as React.CSSProperties}><span>Live before</span></span>
              <span className="g1-line" style={{ "--i": 1 } as React.CSSProperties}><span>your next post.</span></span>
            </h2>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-white/60">
              No developer, no website builder, no new habits for your buyers. They keep chatting where they
              already chat. You stop typing the same answers.
            </p>
          </div>

          <div className="overflow-hidden rounded-lg border border-white/10 bg-black/50 font-mono text-[13px] shadow-2xl">
            <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-3">
              <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
              <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
              <span className="h-2.5 w-2.5 rounded-full bg-white/20" />
              <span className="ml-3 text-[11px] uppercase tracking-[0.2em] text-white/40">first-sale.guma</span>
            </div>
            <div className="space-y-5 p-6 leading-relaxed">
              {[
                ["01", "add product", "Olive Tote · ₱590 · 4 in stock", "AI wrote the caption"],
                ["02", "share link", "luntian.guma.one/olive-tote", "posted to FB, IG, TikTok"],
                ["03", "get paid", "GCash ₱590 · receipt pre-checked", "you tapped Confirm"],
              ].map(([n, cmd, out, note]) => (
                <div key={n}>
                  <p>
                    <span className="text-white/30">{n}</span> <span className="text-emerald-400">$</span>{" "}
                    <span className="text-white">{cmd}</span>
                  </p>
                  <p className="pl-8 text-white/60">→ {out}</p>
                  <p className="flex items-center gap-1.5 pl-8 text-emerald-400/80">
                    <Check className="h-3.5 w-3.5" /> {note}
                  </p>
                </div>
              ))}
              <p className="text-white/40">
                <span className="text-emerald-400">$</span> <span className="animate-pulse">▍</span>
              </p>
            </div>
          </div>
        </div>
        </Reveal>
      </section>

      {/* ─── Human-led AI ─── */}
      <section id="human-led" className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <Reveal>
        <div className="max-w-3xl">
          <Eyebrow>Our principle</Eyebrow>
          <h2 className="mt-4 font-display text-[2.4rem] font-medium leading-[1.02] tracking-[-0.03em] sm:text-5xl lg:text-[3.5rem]">
            <span className="g1-line" style={{ "--i": 0 } as React.CSSProperties}><span>Human-led AI.</span></span>
          </h2>
          <p className="mt-6 text-lg leading-relaxed text-neutral-600">
            Your shop runs on trust: your suki know you, not a bot. So the AI takes the repetitive work and
            leaves every decision that matters to you.
          </p>
        </div>

        <div className="mt-14 grid gap-px overflow-hidden rounded-lg border border-black/15 bg-black/15 md:grid-cols-2">
          <div className="bg-white p-8 sm:p-10">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-neutral-400">The AI does</p>
            <ul className="mt-6 space-y-4">
              {AI_DOES.map((t) => (
                <li key={t} className="flex items-start gap-3 text-[17px]">
                  <Check className="mt-1 h-4 w-4 shrink-0 text-emerald-600" /> {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="bg-[#06100b] p-8 text-white sm:p-10">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-emerald-400">You decide</p>
            <ul className="mt-6 space-y-4">
              {YOU_DECIDE.map((t) => (
                <li key={t} className="flex items-start gap-3 text-[17px]">
                  <UserCheck className="mt-1 h-4 w-4 shrink-0 text-emerald-400" /> {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-5 flex items-center gap-2 text-sm text-neutral-500">
          <X className="h-4 w-4" /> The AI goes quiet in a chat the moment you type in it.
        </p>
        </Reveal>
      </section>

      {/* ─── Works with: names in a bordered panel floating over drifting dust ─── */}
      <section className="relative overflow-hidden bg-black text-white">
        <div className="absolute inset-0">
          <ParticleField />
        </div>
        <div className="relative mx-auto max-w-7xl px-5 py-28 sm:px-8 lg:py-40">
          <Reveal>
            <p className="text-center font-mono text-[11px] uppercase tracking-[0.2em] text-white/40">
              Works with what your buyers already use
            </p>
            <div className="g1-stagger mt-10 grid grid-cols-2 gap-x-6 gap-y-8 border border-white/10 bg-black/40 px-6 py-12 backdrop-blur-[2px] sm:grid-cols-3 sm:px-12 lg:grid-cols-6 lg:py-16">
              {WORKS_WITH.map((w) => (
                <span
                  key={w}
                  className="text-center font-display text-lg font-medium tracking-[-0.01em] text-white/70 transition-colors duration-300 hover:text-white sm:text-xl"
                >
                  {w}
                </span>
              ))}
            </div>
          </Reveal>
        </div>
      </section>


      {/* ─── Two ways to start ─── */}
      <section className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <Reveal>
        <Eyebrow>Get started</Eyebrow>
        <h2 className="mt-4 font-display text-[2.4rem] font-medium leading-[1.02] tracking-[-0.03em] sm:text-5xl lg:text-[3.5rem]">
          <span className="g1-line" style={{ "--i": 0 } as React.CSSProperties}><span>Two ways in.</span></span>
        </h2>
        <div className="mt-12 grid gap-5 md:grid-cols-2">
          <Link
            href={signup}
            className="group flex flex-col justify-between rounded-lg bg-emerald-500 p-9 text-[#06100b] transition hover:bg-emerald-400 sm:p-11"
          >
            <span className="font-mono text-[11px] uppercase tracking-[0.2em]">Path A · Start selling</span>
            <div className="mt-16">
              <p className="font-display text-3xl font-medium leading-tight tracking-[-0.025em] sm:text-[2.1rem]">Open your shop free.</p>
              <p className="mt-3 max-w-sm text-[15px] text-[#06100b]/70">
                Add your first product, get your link, take your first order today.
              </p>
              <span className="mt-8 inline-flex items-center gap-2 font-semibold">
                Start free <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
              </span>
            </div>
          </Link>
          <Link
            href="/model"
            className="group flex flex-col justify-between rounded-lg border border-black/15 bg-white p-9 transition hover:border-black/40 sm:p-11"
          >
            <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-neutral-500">Path B · Look first</span>
            <div className="mt-16">
              <p className="font-display text-3xl font-medium leading-tight tracking-[-0.025em] sm:text-[2.1rem]">Walk through a live shop.</p>
              <p className="mt-3 max-w-sm text-[15px] text-neutral-600">
                Browse, add to cart and check out like a buyer would. No sign-up needed.
              </p>
              <span className="mt-8 inline-flex items-center gap-2 font-semibold">
                Try the demo <ArrowUpRight className="h-4 w-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </span>
            </div>
          </Link>
        </div>
        </Reveal>
      </section>

      {/* ─── Footer ─── */}
      <footer className="bg-[#06100b] text-white">
        <div className="mx-auto max-w-7xl px-5 pb-10 pt-20 sm:px-8">
          <p className="font-display text-[15vw] font-semibold leading-[0.85] tracking-[-0.05em] text-white/[0.06] lg:text-[11rem]">
            Guma One
          </p>
          <div className="mt-10 flex flex-col justify-between gap-6 border-t border-white/10 pt-8 text-sm text-white/50 md:flex-row">
            <p>One app to sell everywhere. Made in the Philippines.</p>
            <nav className="flex flex-wrap gap-6">
              <Link href="/pricing" className="hover:text-white">Pricing</Link>
              <Link href="/contact" className="hover:text-white">Contact</Link>
              <Link href="/privacy" className="hover:text-white">Privacy</Link>
              <Link href="/terms" className="hover:text-white">Terms</Link>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}
