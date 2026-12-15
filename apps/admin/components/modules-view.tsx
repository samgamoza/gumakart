"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Boxes, ExternalLink, Loader2, Megaphone, MessageCircle, Printer, Truck, Wallet, type LucideIcon } from "lucide-react";
import { useLanguage } from "@/lib/i18n/client";

/**
 * GUMA modules: the six tools that plug into GumaKart, with what is true for this shop today.
 * The page reports; it has no switches. A module turns on when its setup step is done, and the
 * action on each row goes to that step.
 */

type State = "on" | "ready" | "soon" | "apart";

interface ModuleCard {
  id: string;
  name: string;
  job: string;
  stage: "live" | "mvp";
  state: State;
  detail: string;
  action: { label: string; href: string; external?: boolean };
}

const ICONS: Record<string, LucideIcon> = {
  gumachat: MessageCircle,
  gumapay: Wallet,
  bayango: Truck,
  printair: Printer,
  gumaads: Megaphone,
  gumapulse: Boxes,
};

const STATE: Record<State, { label: string; cls: string; meaning: string }> = {
  on: {
    label: "On",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-200",
    meaning: "working for your shop now",
  },
  ready: {
    label: "Ready to set up",
    cls: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-200",
    meaning: "one setup step away",
  },
  soon: {
    label: "Coming soon",
    cls: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
    meaning: "built, and not switched on yet",
  },
  apart: {
    label: "On its own site",
    cls: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-200",
    meaning: "works today, not connected to GumaKart yet",
  },
};

export function ModulesView() {
  // The server writes each module's sentences in the saved language, so reload when it changes.
  const { language, t } = useLanguage();
  const [modules, setModules] = useState<ModuleCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    fetch("/api/modules", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { ok: boolean; modules?: ModuleCard[]; error?: string }) => {
        if (d.ok && d.modules) setModules(d.modules);
        else setError(d.error ?? "We couldn't load your modules.");
      })
      .catch(() => setError("We couldn't reach GumaKart. Check your connection and try again."));
  }, []);
  useEffect(load, [load, language]);

  if (error) {
    return (
      <div className="max-w-3xl rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-200" role="alert">
        <p>{t(error)}</p>
        <button
          type="button"
          onClick={load}
          className="mt-3 inline-flex min-h-[44px] items-center rounded-xl bg-red-700 px-4 font-semibold text-white hover:bg-red-800"
        >
          {t("Try again")}
        </button>
      </div>
    );
  }
  if (!modules) {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" /> {t("Loading your modules…")}
      </p>
    );
  }

  const on = modules.filter((m) => m.state === "on").length;
  return (
    <div className="max-w-3xl space-y-5 pb-24" data-testid="modules">
      <p className="text-sm text-slate-600 dark:text-slate-400">
        {t("GumaKart is your home. These GUMA modules plug into it, and you turn each one on when you need it.")}{" "}
        <span className="font-semibold text-slate-900 dark:text-white">
          {on === 1
            ? t("1 of {total} is on for your shop.", { total: modules.length })
            : t("{on} of {total} are on for your shop.", { on, total: modules.length })}
        </span>
      </p>

      <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-white/[0.03]">
        {modules.map((m) => {
          const Icon = ICONS[m.id] ?? Boxes;
          const state = STATE[m.state];
          const actionCls =
            m.state === "ready"
              ? "bg-violet-600 text-white shadow-sm hover:bg-violet-700"
              : "border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.05]";
          const action = (
            <>
              {m.action.label}
              {m.action.external ? <ExternalLink className="h-3.5 w-3.5" aria-hidden /> : <ArrowRight className="h-3.5 w-3.5" aria-hidden />}
            </>
          );
          const actionBase = `inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-colors ${actionCls}`;
          return (
            <li key={m.id} className="flex gap-3.5 p-4 sm:gap-4 sm:p-5" data-testid={`module-${m.id}`} data-state={m.state}>
              <span className="mt-0.5 flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-200">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">{m.name}</h2>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${state.cls}`}>{t(state.label)}</span>
                  {m.stage === "mvp" ? <span className="text-xs text-slate-500 dark:text-slate-400">{t("Early version")}</span> : null}
                </div>
                <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{m.job}</p>
                <p className="mt-2 text-sm text-slate-900 dark:text-slate-200">{m.detail}</p>
                <div className="mt-3">
                  {m.action.external ? (
                    <a href={m.action.href} target="_blank" rel="noreferrer" className={actionBase} aria-label={t("{label} (opens in a new tab)", { label: m.action.label })}>
                      {action}
                    </a>
                  ) : (
                    <Link href={m.action.href} className={actionBase}>
                      {action}
                    </Link>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
        {(Object.keys(STATE) as State[])
          .filter((key) => modules.some((m) => m.state === key))
          .map((key) => (
          <div key={key} className="flex gap-1.5">
            <dt className="shrink-0 font-semibold text-slate-700 dark:text-slate-300">{t(STATE[key].label)}:</dt>
            <dd>{t(STATE[key].meaning)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
