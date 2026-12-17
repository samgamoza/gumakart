import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Minus, Plus, UserCheck } from "lucide-react";
import { GumaLogo } from "@gumakart/ui";
import { body, display } from "@/components/marketing/guma-one/fonts";
import { Reveal } from "@/components/marketing/guma-one/Reveal";
import { ScrollProgress } from "@/components/marketing/guma-one/Motion";
import { ToolDemo, TOOL_DEMO_CSS } from "@/components/marketing/guma-one/ToolDemos";
import { STATUS_LABEL, TOOLS, getTool, type Status } from "@/components/marketing/guma-one/tools";
import { adminUrl } from "@/lib/utils";

type PageProps = { params: Promise<{ tool: string }> };

export function generateStaticParams() {
  return TOOLS.map((t) => ({ tool: t.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const tool = getTool((await params).tool);
  if (!tool) return {};
  return {
    title: `Guma One ${tool.name} — ${tool.line}`,
    description: tool.intro,
  };
}

const CSS = `
  .g1-root { font-family: var(--g1-body), system-ui, sans-serif; }
  .g1-root .font-display { font-family: var(--g1-display), system-ui, sans-serif; }
  .g1-root a:focus-visible, .g1-root summary:focus-visible { outline: 2px solid #34d399; outline-offset: 3px; border-radius: 6px; }
  html:has(.g1-root) { scroll-behavior: smooth; }
  .g1-line { display: block; overflow: hidden; padding-bottom: .06em; margin-bottom: -.06em; }
  .g1-line > span { display: block; animation: g1-rise 1.1s cubic-bezier(.16,1,.3,1) both; animation-delay: calc(var(--i, 0) * 110ms + 120ms); }
  @keyframes g1-rise { from { transform: translateY(110%); } to { transform: none; } }
  .g1-in { animation: g1-fade .9s cubic-bezier(.16,1,.3,1) both; animation-delay: var(--d, 0ms); }
  @keyframes g1-fade { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }
  .g1-stagger > * { opacity: 0; transform: translateY(24px); transition: opacity .8s cubic-bezier(.16,1,.3,1), transform .8s cubic-bezier(.16,1,.3,1), background-color .3s; }
  .g1-reveal[data-seen] .g1-stagger > * { opacity: 1; transform: none; }
  ${Array.from({ length: 10 }, (_, i) => `.g1-reveal[data-seen] .g1-stagger > *:nth-child(${i + 1}) { transition-delay: ${(i + 1) * 70}ms, ${(i + 1) * 70}ms, 0ms; }`).join("\n  ")}
  @media (prefers-reduced-motion: reduce) {
    .g1-line > span, .g1-in { animation: none; }
    .g1-stagger > * { opacity: 1; transform: none; transition: none; }
  }
  ${TOOL_DEMO_CSS}
`;

const STATUS_STYLE: Record<Status, string> = {
  live: "bg-emerald-100 text-emerald-800",
  setup: "bg-amber-100 text-amber-800",
  plan: "bg-violet-100 text-violet-800",
  soon: "bg-sky-100 text-sky-800",
};

const vars = (v: Record<string, string | number>) => v as React.CSSProperties;

function Eyebrow({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <p className={`font-mono text-[11px] uppercase tracking-[0.22em] ${dark ? "text-emerald-400" : "text-emerald-700"}`}>{children}</p>
  );
}

export default async function ToolPage({ params }: PageProps) {
  const tool = getTool((await params).tool);
  if (!tool) notFound();

  const index = TOOLS.findIndex((t) => t.slug === tool.slug);
  const next = TOOLS[(index + 1) % TOOLS.length]!;
  const signup = `${adminUrl}/signup`;
  const titleLines = tool.title.split("|");

  return (
    <div className={`${display.variable} ${body.variable} g1-root min-h-screen bg-[#f3f4f1] text-[#0a0f0c] antialiased`}>
      <style>{CSS}</style>
      <ScrollProgress />

      {/* ─── Header + hero (dark) ─── */}
      <section className="relative overflow-hidden bg-[#06100b] text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.16] [background-image:linear-gradient(rgba(255,255,255,.12)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.12)_1px,transparent_1px)] [background-size:72px_72px] [mask-image:radial-gradient(ellipse_at_70%_40%,black,transparent_75%)]"
        />
        <div aria-hidden className="pointer-events-none absolute -right-40 top-10 h-[560px] w-[560px] rounded-full bg-emerald-500/20 blur-[140px]" />

        <header className="relative mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
          <Link href="/frontend4" aria-label="GumaKart home">
            <GumaLogo on="dark" className="h-8" />
          </Link>
          <div className="flex items-center gap-2">
            <Link href={`${adminUrl}/login`} className="hidden px-3 py-2 text-sm text-white/70 hover:text-white sm:block">
              Log in
            </Link>
            <Link href={signup} className="rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-[#06100b] transition hover:bg-emerald-400">
              Start free
            </Link>
          </div>
        </header>

        {/* Tool tabs */}
        <nav aria-label="Guma One tools" className="relative border-y border-white/10">
          <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-5 sm:px-8 [scrollbar-width:none]">
            {TOOLS.map((t) => {
              const on = t.slug === tool.slug;
              return (
                <Link
                  key={t.slug}
                  href={`/platform/${t.slug}`}
                  aria-current={on ? "page" : undefined}
                  className={`relative shrink-0 px-4 py-3.5 font-mono text-[11px] uppercase tracking-[0.18em] transition ${on ? "text-white" : "text-white/45 hover:text-white"}`}
                >
                  <span className="mr-1.5 text-white/30">{t.n}</span>
                  {t.name}
                  {on && <span className="absolute inset-x-3 bottom-0 h-[2px] bg-emerald-400" />}
                </Link>
              );
            })}
          </div>
        </nav>

        <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-14 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:pb-28 lg:pt-20">
          <div>
            <div className="g1-in">
              <Eyebrow dark>
                {tool.n} / {tool.name} · {tool.line}
              </Eyebrow>
            </div>
            <h1 className="mt-6 font-display text-[2.5rem] font-medium leading-[1.02] tracking-[-0.035em] sm:text-6xl lg:text-[4rem]">
              {titleLines.map((l, i) => (
                <span key={i} className={`g1-line ${i === 1 ? "text-emerald-400" : ""}`} style={vars({ "--i": i })}>
                  <span>{l}</span>
                </span>
              ))}
            </h1>
            <p className="g1-in mt-7 max-w-xl text-[1.0625rem] leading-relaxed text-white/65 sm:text-lg" style={vars({ "--d": "450ms" })}>
              {tool.intro}
            </p>
            <div className="g1-in mt-9 flex flex-col gap-3 sm:flex-row" style={vars({ "--d": "600ms" })}>
              <Link
                href={signup}
                className="group inline-flex items-center justify-center gap-2 rounded-md bg-emerald-500 px-7 py-4 text-base font-semibold text-[#06100b] transition hover:bg-emerald-400"
              >
                Try {tool.name} free <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
              </Link>
              <a
                href="#capabilities"
                className="inline-flex items-center justify-center gap-2 rounded-md border border-white/20 px-7 py-4 text-base font-semibold text-white transition hover:border-white/50"
              >
                See what it does
              </a>
            </div>
          </div>
          <div className="g1-in" style={vars({ "--d": "250ms" })}>
            <ToolDemo slug={tool.slug} />
          </div>
        </div>
      </section>

      {/* ─── Before / after: the digitalization story ─── */}
      <section className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <Reveal>
          <Eyebrow>From manual to digital</Eyebrow>
          <h2 className="mt-4 max-w-3xl font-display text-[2.2rem] font-medium leading-[1.05] tracking-[-0.03em] sm:text-5xl">
            What changes for your business.
          </h2>
          <div className="mt-12 grid gap-px overflow-hidden rounded-lg border border-black/15 bg-black/15 md:grid-cols-2">
            <div className="bg-white p-8 sm:p-10">
              <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-neutral-400">The manual way</p>
              <ul className="g1-stagger mt-6 space-y-4">
                {tool.before.map((t) => (
                  <li key={t} className="flex items-start gap-3 text-[16.5px] text-neutral-600">
                    <Minus className="mt-1 h-4 w-4 shrink-0 text-neutral-400" /> {t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="bg-[#06100b] p-8 text-white sm:p-10">
              <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-emerald-400">With Guma One {tool.name}</p>
              <ul className="g1-stagger mt-6 space-y-4">
                {tool.after.map((t) => (
                  <li key={t} className="flex items-start gap-3 text-[16.5px]">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-emerald-400" /> {t}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Reveal>
      </section>

      {/* ─── Capabilities ─── */}
      <section id="capabilities" className="border-t border-black/15 bg-white">
        <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
          <Reveal>
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
              <div>
                <Eyebrow>What {tool.name} does</Eyebrow>
                <h2 className="mt-4 font-display text-[2.2rem] font-medium leading-[1.05] tracking-[-0.03em] sm:text-5xl">
                  Everything in {tool.name}.
                </h2>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px]">
                {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
                  <span key={s} className={`rounded-full px-2.5 py-1 font-semibold ${STATUS_STYLE[s]}`}>
                    {STATUS_LABEL[s]}
                  </span>
                ))}
              </div>
            </div>
            <div className="g1-stagger mt-12 grid border-l border-t border-black/15 sm:grid-cols-2 lg:grid-cols-3">
              {tool.capabilities.map((c) => (
                <article key={c.title} className="border-b border-r border-black/15 p-7 transition hover:bg-[#f3f4f1] sm:p-8">
                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${STATUS_STYLE[c.status]}`}>
                    {STATUS_LABEL[c.status]}
                  </span>
                  <h3 className="mt-8 font-display text-[1.3rem] font-medium leading-snug tracking-[-0.02em]">{c.title}</h3>
                  <p className="mt-2.5 text-[15px] leading-relaxed text-neutral-600">{c.body}</p>
                </article>
              ))}
            </div>
            <p className="mt-5 text-sm text-neutral-500">
              <strong className="font-semibold text-neutral-700">Needs setup</strong> means it works once you connect your own
              account or get approved. <strong className="font-semibold text-neutral-700">Higher plans</strong> are on paid tiers:{" "}
              <Link href="/pricing" className="underline underline-offset-2 hover:text-neutral-900">see pricing</Link>.
              {" "}<strong className="font-semibold text-neutral-700">Rolling out</strong> is built and being switched on.
            </p>
          </Reveal>
        </div>
      </section>

      {/* ─── How it works ─── */}
      <section className="bg-[#06100b] text-white">
        <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
          <Reveal>
            <Eyebrow dark>How it works</Eyebrow>
            <h2 className="mt-4 font-display text-[2.2rem] font-medium leading-[1.05] tracking-[-0.03em] sm:text-5xl">
              Up and running in four steps.
            </h2>
            <ol className="g1-stagger mt-14 grid gap-px overflow-hidden rounded-lg border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
              {tool.steps.map((s, i) => (
                <li key={s.title} className="bg-[#06100b] p-7 sm:p-8">
                  <span className="font-mono text-sm text-emerald-400">{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="mt-10 font-display text-xl font-medium tracking-[-0.02em]">{s.title}</h3>
                  <p className="mt-2.5 text-[15px] leading-relaxed text-white/60">{s.body}</p>
                </li>
              ))}
            </ol>
            <p className="mt-6 flex items-center gap-2 text-sm text-white/50">
              <UserCheck className="h-4 w-4 text-emerald-400" /> Human-led AI: the AI does the busywork, you make the calls.
            </p>
          </Reveal>
        </div>
      </section>

      {/* ─── Connects with ─── */}
      <section className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <Reveal>
          <Eyebrow>One system, not six apps</Eyebrow>
          <h2 className="mt-4 max-w-3xl font-display text-[2.2rem] font-medium leading-[1.05] tracking-[-0.03em] sm:text-5xl">
            {tool.name} works with the rest of Guma One.
          </h2>
          <div className="g1-stagger mt-12 grid gap-5 md:grid-cols-3">
            {tool.connects.map((c) => {
              const other = getTool(c.to)!;
              return (
                <Link
                  key={c.to}
                  href={`/platform/${other.slug}`}
                  className="group flex flex-col rounded-lg border border-black/15 bg-white p-7 transition hover:border-black/40"
                >
                  <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-emerald-700">
                    {tool.name} + {other.name}
                  </span>
                  <p className="mt-5 flex-1 text-[15.5px] leading-relaxed text-neutral-700">{c.body}</p>
                  <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold">
                    Explore {other.name} <ArrowUpRight className="h-4 w-4 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                  </span>
                </Link>
              );
            })}
          </div>
        </Reveal>
      </section>

      {/* ─── FAQ ─── */}
      <section className="border-t border-black/15 bg-white">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 py-24 sm:px-8 lg:grid-cols-[1fr_1.6fr] lg:py-32">
          <div>
            <Eyebrow>Questions</Eyebrow>
            <h2 className="mt-4 font-display text-[2.2rem] font-medium leading-[1.05] tracking-[-0.03em] sm:text-5xl">
              Asked often.
            </h2>
          </div>
          <div className="divide-y divide-black/10 border-y border-black/10">
            {tool.faq.map((f) => (
              <details key={f.q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-[17px] font-medium [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <Plus className="h-5 w-5 shrink-0 text-emerald-700 transition group-open:rotate-45" />
                </summary>
                <p className="mt-3 max-w-2xl text-[15.5px] leading-relaxed text-neutral-600">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ─── Next tool + CTA ─── */}
      <section className="bg-[#06100b] text-white">
        <div className="mx-auto grid max-w-7xl gap-5 px-5 py-20 sm:px-8 md:grid-cols-2">
          <Link href={signup} className="group flex flex-col justify-between rounded-lg bg-emerald-500 p-9 text-[#06100b] transition hover:bg-emerald-400 sm:p-11">
            <span className="font-mono text-[11px] uppercase tracking-[0.2em]">Get started</span>
            <div className="mt-14">
              <p className="font-display text-3xl font-medium leading-tight tracking-[-0.025em] sm:text-[2.1rem]">Start with {tool.name}. Add the rest when you’re ready.</p>
              <span className="mt-8 inline-flex items-center gap-2 font-semibold">
                Start free <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
              </span>
            </div>
          </Link>
          <Link href={`/platform/${next.slug}`} className="group flex flex-col justify-between rounded-lg border border-white/15 p-9 transition hover:border-white/40 sm:p-11">
            <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-white/50">Next · {next.n}</span>
            <div className="mt-14">
              <p className="font-display text-3xl font-medium leading-tight tracking-[-0.025em] sm:text-[2.1rem]">
                {next.name}: <span className="text-emerald-400">{next.line}</span>
              </p>
              <span className="mt-8 inline-flex items-center gap-2 font-semibold">
                Explore {next.name} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
              </span>
            </div>
          </Link>
        </div>
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-4 border-t border-white/10 px-5 py-8 text-sm text-white/50 sm:px-8 md:flex-row">
          <Link href="/frontend4" className="inline-flex items-center gap-1.5 hover:text-white">
            <ArrowLeft className="h-4 w-4" /> Back to Guma One
          </Link>
          <nav className="flex flex-wrap gap-6">
            <Link href="/pricing" className="hover:text-white">Pricing</Link>
            <Link href="/contact" className="hover:text-white">Contact</Link>
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
            <Link href="/terms" className="hover:text-white">Terms</Link>
          </nav>
        </div>
      </section>
    </div>
  );
}
