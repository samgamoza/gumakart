"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { peso } from "@/components/gumapay/statement-match-line";

/** Phase 36c: whether the courier passed a delivered COD order's cash on, as the order list sends it. */
export interface CodRemittanceView {
  status: "expected" | "remitted" | "short" | "overdue" | "not_due";
  expectedCentavos: number;
  remittedCentavos: number | null;
  feesCentavos: number | null;
  shortCentavos: number;
  deliveredAt: string;
  dueBy: string;
  remittedAt: string | null;
  source: "file" | "seller" | "connector" | null;
  courier: string | null;
}

function manilaDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric" });
}

function daysSince(iso: string): number {
  return Math.max(Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000), 0);
}

/**
 * The COD remittance line on a delivered COD order's card: "COD remitted Dec 20 (₱890 − ₱45 fees)" or
 * "Courier hasn't remitted yet (delivered 9 days ago)", with "Cash received" for own riders and walk-ins.
 * Only records what happened to the cash; the order stays as it is.
 */
export function CodRemittanceLine({
  orderId,
  remittance,
  canDecide,
  onChanged,
}: {
  orderId: string;
  remittance: CodRemittanceView | null | undefined;
  canDecide: boolean;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!remittance || remittance.status === "not_due") return null;
  const r = remittance;

  async function setReceived(received: boolean) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/gumapay/cod/orders/${orderId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ received }),
    });
    const data = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
    setBusy(false);
    if (!res.ok || !data?.ok) {
      setError(data?.error ?? "Could not save this.");
      return;
    }
    onChanged();
  }

  let tone: "ok" | "warn" | "wait" = "wait";
  let title: string;
  if (r.status === "remitted" && r.source === "seller") {
    tone = "ok";
    title = `Cash received${r.remittedAt ? ` ${manilaDay(r.remittedAt)}` : ""} (you marked it)`;
  } else if (r.status === "remitted") {
    tone = "ok";
    const fees = r.feesCentavos ? ` − ${peso(r.feesCentavos)} fees` : "";
    const over = (r.remittedCentavos ?? 0) > r.expectedCentavos ? `, ${peso((r.remittedCentavos ?? 0) - r.expectedCentavos)} more than the order` : "";
    title = `COD remitted${r.remittedAt ? ` ${manilaDay(r.remittedAt)}` : ""} (${peso(r.remittedCentavos ?? r.expectedCentavos)}${fees}${over})`;
  } else if (r.status === "short") {
    tone = "warn";
    title = `Courier remitted ${peso(r.remittedCentavos ?? 0)} of ${peso(r.expectedCentavos)}: ${peso(r.shortCentavos)} short`;
  } else {
    tone = r.status === "overdue" ? "warn" : "wait";
    const days = daysSince(r.deliveredAt);
    title = `Courier hasn't remitted yet (delivered ${days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`})`;
  }

  const Icon = tone === "ok" ? CheckCircle2 : tone === "warn" ? AlertTriangle : Clock;
  const toneClass =
    tone === "ok"
      ? "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-100"
      : tone === "warn"
        ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-100"
        : "border-border bg-muted/40 text-foreground";

  const canMark = canDecide && (r.status === "expected" || r.status === "overdue");
  const canUndo = canDecide && r.status === "remitted" && r.source === "seller";

  return (
    <div className={`mt-2 rounded-md border px-2.5 py-2 text-sm ${toneClass}`} data-testid="cod-remittance" data-status={r.status} role="status">
      <p className="flex items-start gap-1.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{title}</span>
      </p>
      {canMark || canUndo ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-6">
          {canMark ? (
            <button type="button" disabled={busy} onClick={() => void setReceived(true)} className="rounded-md border px-2 py-1 text-xs font-medium disabled:opacity-50">
              {busy ? "Saving…" : "Cash received"}
            </button>
          ) : null}
          {canUndo ? (
            <button type="button" disabled={busy} onClick={() => void setReceived(false)} className="text-xs underline disabled:opacity-50">
              Undo
            </button>
          ) : null}
          {canMark ? <span className="text-xs opacity-80">Own rider or walk-in? Tick this when the cash is in your hands.</span> : null}
        </div>
      ) : null}
      {error ? <p className="mt-1 pl-6 text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
