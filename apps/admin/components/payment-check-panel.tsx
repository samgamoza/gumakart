"use client";

import { AlertTriangle, CheckCircle2, Info, Loader2 } from "lucide-react";

/** Phase 35a: the automatic check of a buyer's payment screenshot, as the order list sends it. */
export interface PaymentCheckView {
  status: "queued" | "done" | "unreadable" | "failed" | "skipped";
  verdict: "match" | "check" | "unreadable" | null;
  skipReason: string | null;
  wallet: string | null;
  amount: string | null;
  reference: string | null;
  paidAt: string | null;
  recipientLast4: string | null;
  flags: Array<{ code: string; severity: "warn" | "note"; text: string }>;
  mock: boolean;
}

const WALLET: Record<string, string> = { gcash: "GCash", maya: "Maya", bank: "bank", instapay: "InstaPay" };

function peso(v: string): string {
  return `₱${Number(v).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function manilaTime(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const SKIP_TEXT: Record<string, string> = {
  monthly_cap: "Automatic check is off until next month (plan limit). Check the screenshot yourself.",
  no_ai_key: "",
  already_paid: "",
};

/** True when the seller should be asked twice before confirming. */
export function paymentCheckNeedsCare(check: PaymentCheckView | null | undefined): boolean {
  return Boolean(check && (check.verdict === "check" || check.verdict === "unreadable"));
}

export function PaymentCheckPanel({ check }: { check: PaymentCheckView | null | undefined }) {
  if (!check) return null;

  if (check.status === "queued") {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-900/80 dark:text-amber-100/80" data-testid="payment-check" data-verdict="queued">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        Checking the screenshot…
      </p>
    );
  }
  if (check.status === "skipped" || check.status === "failed") {
    const text = check.status === "failed" ? "Couldn't check the screenshot automatically. Check it yourself." : SKIP_TEXT[check.skipReason ?? ""] ?? "";
    if (!text) return null;
    return (
      <p className="mt-2 text-xs text-amber-900/80 dark:text-amber-100/80" data-testid="payment-check" data-verdict="off">
        {text}
      </p>
    );
  }

  const warns = check.flags.filter((f) => f.severity === "warn");
  const notes = check.flags.filter((f) => f.severity === "note");
  const ok = check.verdict === "match";
  const parts = [
    check.amount ? peso(check.amount) : null,
    check.wallet && WALLET[check.wallet] ? `to ${WALLET[check.wallet]}${check.recipientLast4 ? ` •••• ${check.recipientLast4}` : ""}` : null,
    check.reference ? `ref ${check.reference}` : null,
    check.paidAt ? manilaTime(check.paidAt) : null,
  ].filter(Boolean);

  return (
    <div
      className={`mt-2 rounded-md border px-2.5 py-2 text-sm ${
        ok
          ? "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-100"
          : "border-rose-200 bg-white text-rose-950 dark:border-rose-400/30 dark:bg-rose-500/10 dark:text-rose-100"
      }`}
      data-testid="payment-check"
      data-verdict={check.verdict ?? ""}
      role="status"
    >
      <p className="flex items-center gap-1.5 font-semibold">
        {ok ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> : <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />}
        {ok ? "Screenshot matches this order" : "Check this before confirming"}
      </p>
      {parts.length > 0 ? <p className="mt-0.5 text-xs opacity-90">Read from the screenshot: {parts.join(" · ")}</p> : null}
      {warns.length > 0 ? (
        <ul className="mt-1 space-y-0.5">
          {warns.map((f) => (
            <li key={f.code} className="flex gap-1.5 text-[13px]">
              <span aria-hidden>•</span>
              <span>{f.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {notes.length > 0 ? (
        <ul className="mt-1 space-y-0.5">
          {notes.map((f) => (
            <li key={f.code} className="flex gap-1.5 text-xs opacity-80">
              <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
              <span>{f.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-1 text-[11px] opacity-70">
        {check.mock ? "Test reading (no AI key set). " : ""}Automatic reading can be wrong. The money in your app is what counts.
      </p>
    </div>
  );
}
