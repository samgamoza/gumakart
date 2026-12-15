"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { Button, formatPrice } from "@gumakart/ui";

/**
 * GumaChat pipeline in the inbox: the six-step rail for this chat's sale, what is being sold,
 * and the buyer's record across channels. The stage moves on its own as links are sent and
 * orders are placed, delivered or cancelled; here the seller can mark a sale lost, reopen it,
 * or add the buyer's mobile number so the chat joins their customer record.
 */

type Platform = "messenger" | "instagram" | "whatsapp";

interface PanelData {
  steps: Array<{ number: number; label: string; outcome: string }>;
  deal: {
    id: string | null;
    stage: string;
    stageLabel: string;
    stepNumber: number | null;
    items: Array<{ title: string; quantity: number; unitPrice: number }>;
    total: number;
    lostReason: string | null;
    orderNumber: string | null;
    canMarkLost: boolean;
    canReopen: boolean;
  };
  customer: { id: string; name: string | null; phone: string; orderCount: number; lifetimeSpend: number; lastOrderAt: string | null } | null;
  channels: Array<{ threadId: string; platform: Platform; buyerName: string | null }>;
}

const CHANNEL_LABEL: Record<Platform, string> = { messenger: "Messenger", instagram: "Instagram", whatsapp: "WhatsApp" };

async function request(url: string, init?: RequestInit): Promise<(PanelData & { ok: true }) | { ok: false; error: string }> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
    const json = (await res.json()) as (PanelData & { ok: true }) | { ok: false; error?: string };
    return json.ok ? json : { ok: false, error: json.error ?? "Something went wrong. Try again." };
  } catch {
    return { ok: false, error: "Couldn't reach the server. Check your connection and try again." };
  }
}

export function InboxDealPanel({ threadId, refreshKey }: { threadId: string; refreshKey: string }) {
  const [data, setData] = useState<PanelData | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmLost, setConfirmLost] = useState(false);
  const [reason, setReason] = useState("");
  const [phone, setPhone] = useState("");

  const load = useCallback(async () => {
    const res = await request(`/api/inbox/${threadId}/deal`);
    if (res.ok) setData(res);
  }, [threadId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  // A different chat starts closed, with nothing half-typed carried over.
  useEffect(() => {
    setOpen(false);
    setConfirmLost(false);
    setReason("");
    setPhone("");
    setError(null);
  }, [threadId]);

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const res = await request(`/api/inbox/${threadId}/deal`, { method: "PATCH", body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return false;
    }
    setData(res);
    return true;
  };

  if (!data) return null;
  const { deal, customer, channels, steps } = data;
  const lost = deal.stage === "CLOSED_LOST";
  const itemCount = deal.items.reduce((n, i) => n + i.quantity, 0);
  const summary = [
    lost ? "Lost" : `Step ${deal.stepNumber} of ${steps.length} · ${deal.stageLabel}`,
    deal.total > 0 ? formatPrice(deal.total) : null,
    itemCount > 0 ? `${itemCount} ${itemCount === 1 ? "item" : "items"}` : null,
  ].filter(Boolean);
  const otherChannels = channels.filter((c) => c.threadId !== threadId);

  return (
    <section data-testid="inbox-deal-panel" aria-label="Sale progress and buyer" className="border-b border-white/10 px-3 py-2">
      <div className="flex items-center gap-3">
        <ol className="flex min-w-0 flex-1 gap-1" aria-label={lost ? "Sale lost" : `Step ${deal.stepNumber} of ${steps.length}: ${deal.stageLabel}`}>
          {steps.map((s) => {
            const state = lost ? "off" : s.number < (deal.stepNumber ?? 0) ? "done" : s.number === deal.stepNumber ? "now" : "todo";
            return (
              <li key={s.number} className="min-w-0 flex-1" title={s.outcome}>
                <span className={`block h-1.5 rounded-full ${state === "done" ? "bg-emerald-400/70" : state === "now" ? "bg-violet-400" : "bg-white/10"}`} />
                <span className={`mt-1 hidden truncate text-xs sm:block ${state === "now" ? "font-medium text-foreground" : "text-muted-foreground"}`}>{s.label}</span>
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          data-testid="inbox-deal-toggle"
          aria-expanded={open}
          aria-controls="inbox-deal-details"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-white/10 hover:text-foreground"
        >
          {open ? "Hide" : "Details"}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </div>

      <p data-testid="inbox-deal-summary" className="mt-1 text-xs text-muted-foreground">
        <span className={lost ? "font-medium text-rose-300" : "font-medium text-foreground"}>{summary[0]}</span>
        {summary.slice(1).map((part) => (
          <span key={String(part)}> · {part}</span>
        ))}
        {lost && deal.lostReason ? <span> · {deal.lostReason}</span> : null}
      </p>

      {open && (
        <div id="inbox-deal-details" className="mt-3 grid gap-4 pb-1 text-xs sm:grid-cols-2">
          <div>
            <h3 className="font-semibold text-foreground">This sale</h3>
            {deal.items.length > 0 ? (
              <ul className="mt-1.5 space-y-1">
                {deal.items.map((i, index) => (
                  <li key={`${i.title}-${index}`} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {i.quantity} × {i.title}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{formatPrice(i.unitPrice * i.quantity)}</span>
                  </li>
                ))}
                <li className="flex justify-between gap-3 border-t border-white/10 pt-1 font-medium text-foreground">
                  <span>Total</span>
                  <span className="tabular-nums">{formatPrice(deal.total)}</span>
                </li>
              </ul>
            ) : (
              <p className="mt-1.5 text-muted-foreground">Nothing quoted yet. Items show here once a checkout link is sent in this chat.</p>
            )}
            {deal.orderNumber && (
              <p className="mt-2">
                <Link href={`/orders?q=${encodeURIComponent(deal.orderNumber)}`} className="font-medium text-emerald-300 hover:underline">
                  Order #{deal.orderNumber}
                </Link>
              </p>
            )}

            {deal.canMarkLost &&
              (confirmLost ? (
                <form
                  className="mt-3 space-y-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await act({ action: "lost", reason: reason.trim() || undefined })) {
                      setConfirmLost(false);
                      setReason("");
                    }
                  }}
                >
                  <label className="block">
                    <span className="text-muted-foreground">Why was it lost? (optional)</span>
                    <input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      maxLength={200}
                      placeholder="Too far to deliver"
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-white/15 bg-white/5 px-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-violet-400 focus:outline-none"
                    />
                  </label>
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" variant="secondary" disabled={busy}>
                      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Mark lost
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmLost(false)} disabled={busy}>
                      Keep it open
                    </Button>
                  </div>
                </form>
              ) : (
                <Button type="button" size="sm" variant="secondary" className="mt-3" data-testid="inbox-deal-lost" onClick={() => setConfirmLost(true)}>
                  Mark as lost
                </Button>
              ))}
            {deal.canReopen && (
              <Button type="button" size="sm" variant="secondary" className="mt-3" data-testid="inbox-deal-reopen" disabled={busy} onClick={() => void act({ action: "reopen" })}>
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Reopen this sale
              </Button>
            )}
          </div>

          <div>
            <h3 className="font-semibold text-foreground">Buyer</h3>
            {customer ? (
              <>
                <p className="mt-1.5">
                  <Link href={`/customers?q=${encodeURIComponent(customer.phone)}`} className="font-medium text-sky-300 hover:underline">
                    {customer.name || customer.phone}
                  </Link>
                  {customer.name ? <span className="text-muted-foreground"> · {customer.phone}</span> : null}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
                  <dt className="text-muted-foreground">Orders</dt>
                  <dd className="text-right tabular-nums text-foreground">{customer.orderCount}</dd>
                  <dt className="text-muted-foreground">Total spent</dt>
                  <dd className="text-right tabular-nums text-foreground">{formatPrice(customer.lifetimeSpend)}</dd>
                  {customer.lastOrderAt && (
                    <>
                      <dt className="text-muted-foreground">Last order</dt>
                      <dd className="text-right text-foreground">{new Date(customer.lastOrderAt).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })}</dd>
                    </>
                  )}
                </dl>
                {otherChannels.length > 0 && (
                  <p className="mt-2 text-muted-foreground">
                    Also chats with you on{" "}
                    {otherChannels.map((c, index) => (
                      <span key={c.threadId}>
                        {index > 0 ? ", " : ""}
                        <Link href={`/inbox?t=${c.threadId}`} className="font-medium text-foreground hover:underline">
                          {CHANNEL_LABEL[c.platform]}
                        </Link>
                      </span>
                    ))}
                    .
                  </p>
                )}
              </>
            ) : (
              <form
                className="mt-1.5 space-y-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await act({ action: "link_phone", phone })) setPhone("");
                }}
              >
                <p className="text-muted-foreground">Not in your customer list yet. Add their mobile number to keep their chats and orders in one record.</p>
                <label className="block">
                  <span className="text-muted-foreground">Buyer's mobile number</span>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    inputMode="tel"
                    autoComplete="off"
                    maxLength={24}
                    placeholder="0917 123 4567"
                    data-testid="inbox-deal-phone"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-white/15 bg-white/5 px-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-violet-400 focus:outline-none"
                  />
                </label>
                <Button type="submit" size="sm" variant="secondary" disabled={busy || phone.trim().length < 7}>
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Add to customers
                </Button>
              </form>
            )}
          </div>

          {error && (
            <p role="alert" className="text-rose-300 sm:col-span-2">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
