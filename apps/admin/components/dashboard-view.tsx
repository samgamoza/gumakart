"use client";

import { useT } from "@/lib/i18n/client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Calculator,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  Link2,
  Package,
  PhoneCall,
  Plus,
  ShoppingBag,
  Store,
  Truck,
  Wallet,
} from "lucide-react";
import { Card, formatPrice } from "@gumakart/ui";
import type { LowStockSummary, SellerToday } from "@gumakart/db";
import { AskGuma } from "@/components/ai/ask-guma";
import { RestockCard } from "@/components/ai/restock-card";
import { PaydayBroadcastBanner, PrintairUpsellCard } from "@/components/ai-suite/growth-cards";

/**
 * Plan §10 — "What needs me today?"
 *   To do (tap → the matching Orders tab) · Today (sales, orders, links vs store)
 *   · Deliveries · your newest checkout link · setup checklist for the new flow.
 */

interface TodayResponse {
  ok: boolean;
  today?: SellerToday;
  urls?: { linkBase: string; storefront: string };
  lowStock?: LowStockSummary | null;
  error?: string;
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

const TODO = [
  { key: "to_confirm", label: "Payments to confirm", hint: "Proof sent or found in your statement", icon: Wallet, tab: "to_confirm" },
  { key: "cod_check", label: "COD to confirm", hint: "Check before packing", icon: PhoneCall, tab: "cod_check" },
  { key: "to_pack", label: "To pack", hint: "Paid or confirmed COD", icon: Package, tab: "to_pack" },
  { key: "to_ship", label: "To book delivery", hint: "Packed, needs a rider", icon: Truck, tab: "to_ship" },
  { key: "attention", label: "Delivery problems", hint: "Failed or returned", icon: AlertTriangle, tab: "attention" },
] as const;

export function DashboardView({ displayName }: { displayName: string }) {
  // `tr`, not `t`: the to-do tiles below already use `t` for a tile.
  const tr = useT();
  const [data, setData] = useState<TodayResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/today", { cache: "no-store" });
      setData((await res.json()) as TodayResponse);
    } catch {
      setData({ ok: false, error: "Couldn't load your dashboard. Check your connection." });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-white/[0.04]" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-white/[0.04]" />
          ))}
        </div>
      </div>
    );
  }
  if (!data.ok || !data.today || !data.urls) {
    return (
      <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-100">
        <p className="font-semibold">{tr("We couldn't load today's numbers.")}</p>
        <p className="mt-1">{tr(data.error ?? "Check your connection and try again.")} {tr("Your orders and links are safe.")}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setData(null);
              void load();
            }}
            className="inline-flex min-h-[44px] items-center rounded-xl bg-red-700 px-4 font-semibold text-white hover:bg-red-800"
          >
            {tr("Try again")}
          </button>
          <Link href="/orders" className="inline-flex min-h-[44px] items-center rounded-xl border border-red-300 px-4 font-semibold dark:border-red-400/40">
            {tr("Go to Orders")}
          </Link>
        </div>
      </div>
    );
  }

  const { today, urls } = data;
  const linkUrl = today.latestLink ? `${urls.linkBase}${today.latestLink.code}` : null;
  const totalTodo = today.todo.to_confirm + (today.todo.cod_check ?? 0) + today.todo.to_pack + today.todo.to_ship + today.todo.attention;
  const required = today.setup.filter((s) => !s.optional);
  const requiredDone = required.filter((s) => s.done).length;
  const settingUp = requiredDone < required.length;
  const nextStepId = today.setup.find((s) => !s.optional && !s.done)?.id;
  // Before the first link and the first order there is nothing to count yet; the checklist leads.
  const quietStart =
    settingUp &&
    today.linkCount === 0 &&
    totalTodo === 0 &&
    today.todo.to_pay === 0 &&
    today.today.orders === 0 &&
    today.deliveries.booked + today.deliveries.outForDelivery + today.deliveries.deliveredToday === 0 &&
    !(data.lowStock && data.lowStock.lowCount > 0);

  async function copyLink() {
    if (!linkUrl) return;
    try {
      await navigator.clipboard.writeText(linkUrl);
    } catch {
      /* clipboard blocked; the link is visible to copy by hand */
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  const setupCard = (
    <Card className={settingUp ? "border-violet-200 ring-1 ring-violet-100 dark:border-primary/40 dark:ring-0" : ""}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            {settingUp ? tr("Start selling in a few steps") : tr("You're set up")}
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {settingUp
              ? tr("{done} of {total} done · each takes about a minute", { done: requiredDone, total: required.length })
              : tr("Want a full shop page too? It's optional — checkout links work without it.")}
          </p>
        </div>
        <div
          className="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10"
          role="progressbar"
          aria-label={tr("Setup progress")}
          aria-valuemin={0}
          aria-valuemax={required.length}
          aria-valuenow={requiredDone}
        >
          <div
            className="h-full rounded-full bg-emerald-500 transition-[width] duration-500"
            style={{ width: `${Math.round((requiredDone / Math.max(1, required.length)) * 100)}%` }}
          />
        </div>
      </div>
      <ol className="space-y-2">
        {today.setup
          .filter((step) => settingUp || (step.optional && !step.done))
          .map((step) => {
            const isNext = step.id === nextStepId;
            return (
              <li
                key={step.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${
                  isNext ? "border-violet-300 bg-violet-50/60 dark:border-primary/40 dark:bg-primary/10" : "border-slate-200 dark:border-white/10"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5 text-sm">
                  {step.done ? (
                    <CheckCircle2 className="h-5 w-5 flex-none text-emerald-500" aria-label={tr("Done")} />
                  ) : (
                    <Circle className="h-5 w-5 flex-none text-slate-300 dark:text-slate-600" aria-label={tr("Not done")} />
                  )}
                  <span className={step.done ? "text-slate-400 line-through" : "font-medium text-slate-800 dark:text-slate-100"}>{tr(step.label)}</span>
                  {step.optional && !step.done && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-white/10 dark:text-slate-300">
                      {tr("optional")}
                    </span>
                  )}
                </span>
                {!step.done && (
                  <Link
                    href={step.href}
                    className={`inline-flex min-h-[40px] flex-none items-center gap-1 rounded-xl px-3.5 text-sm font-semibold transition-colors ${
                      isNext
                        ? "bg-violet-600 text-white hover:bg-violet-700"
                        : "border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                    }`}
                  >
                    {tr(step.action)}
                    {isNext && <ArrowRight className="h-4 w-4" aria-hidden />}
                  </Link>
                )}
              </li>
            );
          })}
      </ol>
    </Card>
  );

  return (
    <div className="space-y-6">
      <PaydayBroadcastBanner />
      {/* Greeting — Phase 34 Palenke header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="pk-chip">{tr("Seller dashboard")}</span>
          <h2 className="mt-2 flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {today.shop.name}
            {today.shop.status === "active" && <BadgeCheck className="h-5 w-5 text-emerald-500 dark:text-emerald-400" />}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {tr("{greeting}, {name} — here's your shop today.", { greeting: tr(greeting()), name: displayName.split(" ")[0] ?? "" })}
          </p>
        </div>
        <Link
          href="/checkout-links"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-violet-600/25 transition hover:-translate-y-0.5 hover:bg-violet-700 dark:shadow-none"
        >
          <Plus className="h-4 w-4" /> {tr("New checkout link")}
        </Link>
      </div>

      {settingUp && setupCard}

      {quietStart ? (
        <p
          className="rounded-2xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500 dark:border-white/10 dark:text-slate-400"
          data-testid="quiet-start"
        >
          {tr("Your orders, sales and deliveries will show here after your first order.")}
        </p>
      ) : (
      <>
      {/* To do */}
      <section aria-labelledby="todo-heading">
        <div className="mb-3 flex items-baseline justify-between">
          <h3 id="todo-heading" className="pk-label">{tr("What needs you today")}</h3>
          {totalTodo === 0 &&
            (settingUp && today.today.orders === 0 ? (
              <span className="pk-chip !bg-slate-100 !text-slate-600 dark:!bg-white/10 dark:!text-slate-300">{tr("No orders yet")}</span>
            ) : (
              <span className="pk-chip !bg-emerald-50 !text-emerald-700 dark:!bg-emerald-500/15 dark:!text-emerald-200">{tr("All caught up")}</span>
            ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {TODO.map((t) => {
            const n = today.todo[t.key];
            const Icon = t.icon;
            const urgent = n > 0;
            const warn = t.key === "attention";
            return (
              <Link
                key={t.key}
                href={`/orders?tab=${t.tab}`}
                data-testid={`todo-${t.key}`}
                aria-label={tr("{label}: {n}. {hint}. Open the list.", { label: tr(t.label), n, hint: tr(t.hint) })}
                className={`group rounded-2xl border bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,.04),0_10px_30px_-18px_rgba(15,23,42,.18)] transition hover:-translate-y-0.5 dark:shadow-none ${
                  urgent
                    ? warn
                      ? "border-amber-300 ring-1 ring-amber-200 dark:border-amber-400/40 dark:bg-amber-400/10 dark:ring-0"
                      : "border-violet-300 ring-1 ring-violet-200 dark:border-primary/40 dark:bg-primary/10 dark:ring-0"
                    : "border-slate-200 dark:border-white/10 dark:bg-white/[0.03]"
                }`}
              >
                <div className="flex items-start justify-between">
                  <span
                    className={`grid h-9 w-9 place-items-center rounded-xl ${
                      warn ? "bg-amber-50 text-amber-600 dark:bg-amber-400/15 dark:text-amber-200" : "bg-violet-50 text-violet-600 dark:bg-white/10 dark:text-slate-200"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  {urgent ? (
                    <span className={`pk-chip ${warn ? "!bg-amber-50 !text-amber-700 dark:!bg-amber-400/15 dark:!text-amber-200" : ""}`}>{tr("Needs you")}</span>
                  ) : (
                    <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5" />
                  )}
                </div>
                <p className="pk-label mt-4">{tr(t.label)}</p>
                <p className={`mt-1 font-display text-3xl font-bold tracking-tight ${urgent ? "text-slate-900 dark:text-white" : "text-slate-300 dark:text-slate-500"}`}>{n}</p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{tr(t.hint)}</p>
              </Link>
            );
          })}
        </div>
        {today.todo.to_pay > 0 && (
          <Link href="/orders?tab=to_pay" className="mt-2 inline-block text-xs text-slate-500 hover:text-violet-700 dark:text-slate-400 dark:hover:text-white">
            {today.todo.to_pay === 1
              ? tr("1 order waiting for the buyer to pay →")
              : tr("{n} orders waiting for the buyer to pay →", { n: today.todo.to_pay })}
          </Link>
        )}
        {data.lowStock && data.lowStock.lowCount > 0 && (
          <Link
            href="/inventory?filter=low"
            className="mt-3 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 transition hover:bg-amber-100/70 dark:border-amber-400/25 dark:bg-amber-400/[0.06] dark:hover:bg-amber-400/10"
            data-testid="low-stock-alert"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-none text-amber-600 dark:text-amber-300" />
            <span className="min-w-0 text-sm">
              <span className="font-semibold text-amber-900 dark:text-amber-100">
                {data.lowStock.lowCount === 1 ? tr("1 item running low") : tr("{n} items running low", { n: data.lowStock.lowCount })}
                {data.lowStock.soldOutCount > 0 ? ` · ${tr("{n} sold out", { n: data.lowStock.soldOutCount })}` : ""}
              </span>
              <span className="block truncate text-xs text-amber-800/70 dark:text-slate-400">
                {data.lowStock.items.map((i) => `${i.title} (${i.stockQty})`).join(" · ")}
              </span>
            </span>
            <span className="ml-auto flex-none text-xs font-semibold text-amber-700 dark:text-amber-200">{tr("Restock →")}</span>
          </Link>
        )}
      </section>

      {/* Today + deliveries — the violet hero card is palenkeAi's signature */}
      <section className="grid gap-3 lg:grid-cols-3">
        <div
          className="relative overflow-hidden rounded-3xl bg-[linear-gradient(160deg,hsl(160_40%_16%),hsl(160_30%_8%)_60%,hsl(38_60%_22%))] p-5 text-white shadow-xl shadow-emerald-950/20 lg:col-span-2"
          data-testid="today-hero"
        >
          <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-fuchsia-400/20 blur-3xl dark:bg-fuchsia-400/20" />
          <p className="relative text-[11px] font-semibold uppercase tracking-[0.14em] text-violet-200 dark:text-violet-200">{tr("Today")}</p>
          <div className="relative mt-2 flex flex-wrap items-end gap-x-10 gap-y-2">
            <div>
              <p className="font-display text-4xl font-bold tracking-tight">{formatPrice(today.today.sales)}</p>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-violet-200/80 dark:text-violet-200/80">{tr("Sales")}</p>
            </div>
            <div>
              <p className="font-display text-4xl font-bold tracking-tight">{today.today.orders}</p>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-violet-200/80 dark:text-violet-200/80">{tr("Orders")}</p>
            </div>
          </div>
          <div className="relative mt-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div className="rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-sm dark:bg-white/10">
              <p className="flex items-center gap-1.5 text-xs text-violet-100 dark:text-violet-100">
                <Link2 className="h-3.5 w-3.5" /> {tr("From checkout links")}
              </p>
              <p className="mt-1 font-semibold">
                {today.today.byChannel.checkoutLinks.orders} · {formatPrice(today.today.byChannel.checkoutLinks.sales)}
              </p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-sm dark:bg-white/10">
              <p className="flex items-center gap-1.5 text-xs text-violet-100 dark:text-violet-100">
                <Store className="h-3.5 w-3.5" /> {tr("From your online store")}
              </p>
              <p className="mt-1 font-semibold">
                {today.today.byChannel.store.orders} · {formatPrice(today.today.byChannel.store.sales)}
              </p>
            </div>
            <Link href="/pos" className="rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-sm transition hover:bg-white/20 dark:bg-white/10">
              <p className="flex items-center gap-1.5 text-xs text-violet-100 dark:text-violet-100">
                <Calculator className="h-3.5 w-3.5" /> {tr("In-store (POS)")}
              </p>
              <p className="mt-1 font-semibold">
                {today.today.byChannel.pos?.orders ?? 0} · {formatPrice(today.today.byChannel.pos?.sales ?? 0)}
              </p>
            </Link>
          </div>
        </div>

        <Card className="dark:border-white/10 dark:bg-white/[0.03]">
          <p className="pk-label">{tr("Deliveries")}</p>
          <ul className="mt-3 space-y-2.5 text-sm">
            {[
              ["Rider booked", today.deliveries.booked],
              ["Out for delivery", today.deliveries.outForDelivery],
              ["Delivered today", today.deliveries.deliveredToday],
            ].map(([label, n]) => (
              <li key={String(label)} className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                <span>{tr(String(label))}</span>
                <span className="font-display text-base font-bold text-slate-900 dark:text-white">{n}</span>
              </li>
            ))}
          </ul>
          <Link href="/orders?tab=shipping" className="mt-3 inline-block text-xs font-semibold text-violet-700 hover:text-violet-900 dark:text-slate-400 dark:hover:text-white">
            {tr("See deliveries →")}
          </Link>
        </Card>
      </section>
      </>
      )}

      <RestockCard />
      <PrintairUpsellCard />

      {/* Checkout link: while setting up, the checklist's "Make a link" step covers this. */}
      {!quietStart && (
      <Card className="border-white/10 bg-white/[0.03]">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15">
            <Link2 className="h-4 w-4 text-primary" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white">
              {today.latestLink ? tr("Your newest checkout link") : tr("Make your first checkout link")}
            </p>
            <p className="text-xs text-slate-400">
              {tr("Paste it in your FB post, IG bio, TikTok or Messenger chat. Buyers order on one page.")}
            </p>
          </div>
        </div>
        {today.latestLink && linkUrl ? (
          <>
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-white/10 bg-black/20 py-2 pl-3 pr-2">
              <span className="min-w-0 flex-1 truncate text-sm text-slate-200">
                <span className="font-medium">{today.latestLink.title}</span>
                <span className="ml-2 font-mono text-xs text-primary">{linkUrl.replace(/^https?:\/\//, "")}</span>
              </span>
              <button
                type="button"
                onClick={() => void copyLink()}
                className="inline-flex flex-none items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? tr("Copied") : tr("Copy")}
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              {tr("{views} views · {orders} orders", { views: today.latestLink.viewCount, orders: today.latestLink.orderCount })} ·{" "}
              <Link href="/checkout-links" className="text-slate-300 hover:underline">
                {today.linkCount === 1 ? tr("All 1 link") : tr("All {n} links", { n: today.linkCount })}
              </Link>
            </p>
          </>
        ) : (
          <Link
            href="/checkout-links"
            className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-sm text-slate-200 hover:bg-white/[0.05]"
          >
            <Plus className="h-4 w-4" /> {tr("New checkout link")}
          </Link>
        )}
      </Card>
      )}

      {/* Setup: once required steps are done, only the optional store prompt remains down here. */}
      {!settingUp && today.setup.some((s) => s.optional && !s.done) && setupCard}

      {/* Shortcuts */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { href: "/orders", label: "Orders", icon: ShoppingBag },
          { href: "/products", label: "Products", icon: Package },
          { href: "/customers", label: "Customers", icon: BadgeCheck },
        ].map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3 text-sm text-slate-200 hover:bg-white/[0.06]"
          >
            <s.icon className="h-4 w-4 text-slate-500" /> {tr(s.label)}
          </Link>
        ))}
        {today.shop.status === "active" && (
          <a
            href={urls.storefront}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3 text-sm text-slate-200 hover:bg-white/[0.06]"
          >
            <ExternalLink className="h-4 w-4 text-slate-500" /> {tr("Online store")}
          </a>
        )}
      </div>
      <AskGuma />
    </div>
  );
}
