"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { GumaLogo } from "@gumakart/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { useT } from "@/lib/i18n/client";

/** Every screen a new seller passes, counted from the first one (email sign-up's code screen is part of "Your account"). */
const ONBOARDING_STEPS = ["Your account", "Your business", "First product", "How you get paid", "Share your link"] as const;
export type OnboardingStep = 1 | 2 | 3 | 4 | 5;

const POINTS = [
  { title: "One link for every channel", body: "Share the same checkout link in Facebook, Messenger, Instagram, TikTok, Shopee or Lazada chats." },
  { title: "You get paid directly", body: "Buyers pay by GCash, Maya or cash on delivery. Guma never holds your money." },
  { title: "Five short steps", body: "Your account, your business, first product, payments, then your link is ready to share." },
] as const;

/** Compact "Step 2 of 5 · Your business" header with a bar, shown on phones (and on the narrow card). */
function StepHeader({ step, className }: { step: OnboardingStep; className: string }) {
  const t = useT();
  return (
    <div className={className}>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
        {t("Step {step} of {total}", { step, total: ONBOARDING_STEPS.length })} · {t(ONBOARDING_STEPS[step - 1]!)}
      </p>
      <div className="flex gap-1.5" aria-hidden>
        {ONBOARDING_STEPS.map((label, i) => (
          <div key={label} className={`h-1.5 flex-1 rounded-full ${i + 1 <= step ? "bg-emerald-600" : "bg-white/10"}`} />
        ))}
      </div>
    </div>
  );
}

/**
 * Auth / onboarding shell. Default is the narrow centred card (login, forgot password…).
 * `wide` is for onboarding: on desktop a brand + progress column sits beside a roomier form card;
 * on phones it collapses to one column with a compact progress header. `step` is 1–5.
 * `brand="gumakart"` shows the GumaKart logo, for the seller sign-up and setup screens a visitor reaches from
 * kart.guma.one. Login and "Sign in with Guma One" keep the Guma One logo, since that account is shared.
 */
export function AuthLayout({
  title,
  subtitle,
  children,
  wide = false,
  step,
  brand = "guma",
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  wide?: boolean;
  step?: OnboardingStep;
  brand?: "guma" | "gumakart";
}) {
  const t = useT();
  const mark = (size: string) =>
    brand === "gumakart" ? (
      <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/gumakart-logo.png" alt="GumaKart" width={1000} height={246} draggable={false} className={`w-auto dark:hidden ${size}`} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/gumakart-logo-white.png" alt="GumaKart" width={1000} height={246} draggable={false} className={`hidden w-auto dark:block ${size}`} />
      </>
    ) : (
      <>
        <GumaLogo on="light" className={`dark:hidden ${size}`} />
        <GumaLogo on="dark" className={`hidden dark:block ${size}`} />
      </>
    );
  const homeLabel = brand === "gumakart" ? "GumaKart home" : "Guma One home";
  const logo = (cls: string) => (
    <Link href="/" className={cls} aria-label={homeLabel}>
      {mark("h-10 lg:h-11")}
    </Link>
  );

  return (
    <div className="relative min-h-screen overflow-hidden bg-guma-navy">
      {/* Ambient background */}
      <div className="pointer-events-none absolute inset-0 grid-bg grid-bg-fade opacity-60" />
      <div className="pointer-events-none absolute -top-40 left-1/4 h-[480px] w-[480px] rounded-full bg-guma-purple/15 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-40 right-1/4 h-[420px] w-[420px] rounded-full bg-guma-emerald/10 blur-[120px]" />
      <div className="absolute right-3 top-3 z-10">
        <LanguageToggle onDark />
      </div>

      {wide ? (
        <div className="relative mx-auto grid min-h-screen w-full max-w-6xl items-center gap-10 px-4 py-10 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:px-10">
          <aside className="hidden lg:block">
            {logo("inline-flex min-h-11 items-center")}
            <h2 className="mt-10 font-display text-4xl font-bold leading-[1.1] tracking-tight text-white">
              {t("Turn every “MINE” into a paid order.")}
            </h2>
            <p className="mt-4 max-w-md text-base leading-relaxed text-slate-300">
              {t("Set up your shop once. Then send one checkout link and let buyers finish on their own.")}
            </p>

            {step && (
              <ol className="mt-10 grid gap-1" aria-label={t("Setup progress")}>
                {ONBOARDING_STEPS.map((label, i) => {
                  const n = i + 1;
                  const state = n < step ? "done" : n === step ? "current" : "todo";
                  return (
                    <li key={label} aria-current={state === "current" ? "step" : undefined} className="flex items-center gap-3 py-1.5">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${
                          state === "todo"
                            ? "border-white/20 text-slate-400"
                            : "border-emerald-700 bg-emerald-700 text-white"
                        }`}
                      >
                        {state === "done" ? <Check className="h-4 w-4" aria-hidden /> : n}
                      </span>
                      <span className={`text-[15px] ${state === "current" ? "font-semibold text-white" : "text-slate-300"}`}>{t(label)}</span>
                    </li>
                  );
                })}
              </ol>
            )}

            <ul className="mt-10 grid gap-5 border-t border-white/10 pt-8">
              {POINTS.map((p) => (
                <li key={p.title}>
                  <p className="text-sm font-semibold text-white">{t(p.title)}</p>
                  <p className="mt-1 max-w-md text-sm leading-relaxed text-slate-400">{t(p.body)}</p>
                </li>
              ))}
            </ul>
          </aside>

          <div className="mx-auto w-full max-w-xl lg:max-w-none">
            {logo("mb-6 flex min-h-11 items-center justify-center lg:hidden")}
            <div className="rounded-3xl glass-strong p-6 shadow-2xl shadow-black/40 sm:p-10">
              {step && <StepHeader step={step} className="mb-6 lg:hidden" />}
              <div className="mb-8">
                <h1 className="font-display text-3xl font-bold tracking-tight text-white">{t(title)}</h1>
                <p className="mt-2 text-[15px] leading-relaxed text-slate-400">{t(subtitle)}</p>
              </div>
              {children}
            </div>
          </div>
        </div>
      ) : (
        <div className="relative mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12">
          <Link href="/" className="mb-8 flex min-h-11 items-center justify-center" aria-label={homeLabel}>
            {mark("h-11")}
          </Link>

          <div className="rounded-2xl glass-strong p-6 shadow-2xl shadow-black/40 sm:p-8">
            {step && <StepHeader step={step} className="mb-6" />}
            <div className="mb-6 text-center">
              <h1 className="font-display text-2xl font-bold text-white">{t(title)}</h1>
              <p className="mt-2 text-sm text-slate-400">{t(subtitle)}</p>
            </div>
            {children}
          </div>
        </div>
      )}
    </div>
  );
}

export function AuthField({
  label,
  id,
  children,
}: {
  label: string;
  id: string;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-300">
        {t(label)}
      </label>
      {children}
    </div>
  );
}

export const authInputClassName =
  "h-12 w-full rounded-xl border border-white/10 bg-guma-navy/60 px-3.5 text-[15px] text-white placeholder:text-slate-500 outline-none transition focus:border-guma-purple/50 focus:ring-2 focus:ring-guma-purple/20";

export function AuthError({ message }: { message: string | null }) {
  const t = useT();
  if (!message) return null;
  return (
    <div role="alert" className="rounded-xl border border-guma-rose/25 bg-guma-rose/10 px-3 py-2 text-sm text-guma-rose">
      {t(message)}
    </div>
  );
}

export function AuthSubmitButton({
  loading,
  children,
}: {
  loading: boolean;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <button
      type="submit"
      disabled={loading}
      className="flex h-12 w-full items-center justify-center rounded-xl gradient-cta text-[15px] font-semibold text-white shadow-lg shadow-indigo-900/20 transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:opacity-60"
    >
      {loading ? t("Please wait…") : children}
    </button>
  );
}
