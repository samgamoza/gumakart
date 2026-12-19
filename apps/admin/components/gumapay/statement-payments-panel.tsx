"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { accountLabel, manilaTime, peso } from "./statement-match-line";

/**
 * Phase 36b: the To confirm tab's statement section. Payments found in the shop's own GCash / Maya /
 * bank statements, ready to confirm; part payments; and lines that need the seller's eye.
 * Nothing here marks an order paid without the seller's tap (decision B).
 */

interface ReviewLine {
  id: string;
  accountKey: string;
  direction: "in" | "out";
  amountCentavos: number;
  occurredAt: string;
  reference: string | null;
  memo: string | null;
  counterpartyName: string | null;
  status: string;
  reviewReason: string | null;
  rule: string | null;
}
interface ReviewOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  dueCentavos: number;
  paymentState: string;
}
interface OrderGroup {
  order: ReviewOrder;
  lines: ReviewLine[];
  receivedCentavos: number;
}
interface Review {
  ready: OrderGroup[];
  partial: OrderGroup[];
  review: Array<{ line: ReviewLine; candidates: ReviewOrder[] }>;
  unmatched: ReviewLine[];
  reversedPaid: Array<{ order: ReviewOrder; line: ReviewLine }>;
}

/** What the panel lists, for the To confirm tab's number and its empty message. */
export interface StatementReviewSummary {
  /** Orders with money found that still need the seller's Confirm. */
  orderIds: string[];
  /** Payments that fit no single order: the seller picks one. */
  lines: number;
  /** Paid orders whose money went back out. Listed, but not counted: there is no tap that clears them. */
  reversed: number;
}

/** Reads the same list the panel shows. Null when it can't be read; the panel shows its own error. */
export async function fetchStatementReviewSummary(): Promise<StatementReviewSummary | null> {
  try {
    const json = await (await fetch("/api/gumapay/matches")).json();
    return json.ok ? summarize(json as Review) : null;
  } catch {
    return null;
  }
}

function summarize(review: Review): StatementReviewSummary {
  return {
    orderIds: [...review.ready, ...review.partial].map((g) => g.order.id),
    lines: review.review.length,
    reversed: review.reversedPaid.length,
  };
}

/** An order the seller can link a payment to (open, not yet paid). */
export interface LinkableOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  dueCentavos: number;
}

const primaryBtn =
  "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-violet-700 disabled:opacity-60";
const secondaryBtn =
  "inline-flex min-h-[40px] items-center rounded-xl border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50";
const quietBtn =
  "inline-flex min-h-[40px] items-center rounded-xl px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted disabled:opacity-50";

function reasonText(line: ReviewLine, candidates: ReviewOrder[]): string {
  const first = candidates[0];
  switch (line.reviewReason) {
    case "two_orders_named":
      return "The message names more than one order. Link it to the right one.";
    case "order_closed":
      return `Paid to ${first ? first.orderNumber : "an order"}, which is already paid or cancelled.`;
    case "amount_only_one":
      return `Possible match: ${peso(line.amountCentavos)}${line.counterpartyName ? ` from ${line.counterpartyName}` : ""} at ${manilaTime(line.occurredAt)}${first ? ` for ${first.orderNumber}` : ""}. Check it.`;
    case "amount_only_many":
      return `Same amount as ${candidates.length} open orders. Pick the right one.`;
    case "proof_ref_many":
      return "This reference was sent for more than one order.";
    case "extra_payment":
      return `${first ? first.orderNumber : "The order"} is already covered. The buyer may have paid twice.`;
    case "over_split":
      return `More than ${first ? `${first.orderNumber}'s` : "the order"} total, across several transfers.`;
    case "rejected_by_seller":
      return `You said you didn't receive this for ${first ? first.orderNumber : "the order"}.`;
    case "reversal_unlinked":
      return "Money went out that looks like a refund or reversal. We couldn't tie it to a payment.";
    case "partial_reversal":
      return "Part of a payment went back out.";
    default:
      return "Check this payment.";
  }
}

function LineFacts({ line }: { line: ReviewLine }) {
  const parts = [
    `${line.direction === "out" ? "Out of" : "Into"} ${accountLabel(line.accountKey)}`,
    manilaTime(line.occurredAt),
    line.counterpartyName,
    line.reference ? `ref ${line.reference}` : null,
  ].filter(Boolean);
  return (
    <p className="text-xs text-muted-foreground">
      {parts.join(" · ")}
      {line.memo ? <span className="block truncate">“{line.memo}”</span> : null}
    </p>
  );
}

export function StatementPaymentsPanel({
  linkableOrders,
  onChanged,
  onSummary,
}: {
  linkableOrders: LinkableOrder[];
  /** Called after a decision changed orders, so the order list reloads. */
  onChanged: () => void;
  /** Called each time the list loads, so the tab's number matches what is shown here. */
  onSummary?: (summary: StatementReviewSummary) => void;
}) {
  const [data, setData] = useState<Review | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [linkPick, setLinkPick] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/gumapay/matches");
      const json = await res.json();
      if (json.ok) {
        setData(json as Review);
        onSummary?.(summarize(json as Review));
        setLoadError(null);
      } else {
        setLoadError(json.error ?? "Could not load statement payments.");
      }
    } catch {
      setLoadError("Could not load statement payments. Check your connection.");
    }
  }, [onSummary]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirm(orderIds: string[]) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/gumapay/matches/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderIds }),
      });
      const json = await res.json();
      if (!json.ok) {
        setError(json.error ?? "Could not confirm payments.");
      } else {
        const failed = (json.results as Array<{ ok: boolean; orderId: string; error?: string }>).filter((r) => !r.ok);
        setNotice(`${json.confirmed} payment${json.confirmed === 1 ? "" : "s"} confirmed.`);
        if (failed.length) setError(`${failed.length} not confirmed: ${failed.map((f) => f.error).join(" ")}`);
        setDialogOpen(false);
        onChanged();
      }
    } catch {
      setError("Network error while confirming.");
    } finally {
      setBusy(false);
      void load();
    }
  }

  async function decide(lineId: string, body: { action: "link"; orderId: string } | { action: "ignore" } | { action: "undo" }) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/gumapay/matches/lines/${lineId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!json.ok) setError(json.error ?? "Could not save that.");
      else {
        setNotice(body.action === "link" ? "Linked. Confirm it under Found in your statements." : body.action === "ignore" ? "Marked as not an order payment." : "Undone.");
        onChanged();
      }
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
      void load();
    }
  }

  if (loadError) return <p className="mb-4 text-sm text-red-700 dark:text-red-300">{loadError}</p>;
  if (!data) return null;
  const total = data.ready.length + data.partial.length + data.review.length + data.reversedPaid.length;
  if (total === 0 && data.unmatched.length === 0) return null;

  const openDialog = () => {
    setTicked(new Set(data.ready.map((g) => g.order.id)));
    setDialogOpen(true);
  };

  const linkControls = (line: ReviewLine, candidates: ReviewOrder[]) => {
    if (line.direction !== "in") return null;
    const choices = [
      ...candidates.filter((c) => c.paymentState !== "paid").map((c) => ({ id: c.id, label: `${c.orderNumber} · ${c.customerName} · ${peso(c.dueCentavos)}` })),
      ...linkableOrders
        .filter((o) => !candidates.some((c) => c.id === o.id))
        .map((o) => ({ id: o.id, label: `${o.orderNumber} · ${o.customerName} · ${peso(o.dueCentavos)}` })),
    ];
    if (choices.length === 0) return null;
    const picked = linkPick[line.id] ?? choices[0]!.id;
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="sr-only" htmlFor={`link-${line.id}`}>
          Link to order
        </label>
        <select
          id={`link-${line.id}`}
          className="h-10 max-w-[18rem] rounded-lg border border-border bg-card px-2 text-sm"
          value={picked}
          onChange={(e) => setLinkPick((p) => ({ ...p, [line.id]: e.target.value }))}
          disabled={busy}
        >
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <button type="button" className={secondaryBtn} disabled={busy} onClick={() => void decide(line.id, { action: "link", orderId: picked })}>
          Link to order
        </button>
      </div>
    );
  };

  return (
    <section className="mb-5 space-y-4" aria-label="Payments found in your statements" data-testid="statement-payments">
      {notice ? <p className="text-sm text-emerald-800 dark:text-emerald-200" role="status">{notice}</p> : null}
      {error ? <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p> : null}

      {data.reversedPaid.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-950 dark:border-rose-400/30 dark:bg-rose-500/10 dark:text-rose-100">
          {data.reversedPaid.map(({ order, line }) => (
            <p key={line.id} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>
                <strong>{order.orderNumber}</strong> is paid, but {peso(line.amountCentavos)} went back out of your {accountLabel(line.accountKey)} on{" "}
                {manilaTime(line.occurredAt)}. Check with the buyer before you ship. Nothing was changed on the order.
              </span>
            </p>
          ))}
        </div>
      )}

      {data.ready.length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-400/30 dark:bg-emerald-500/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-emerald-950 dark:text-emerald-100">
              <CheckCircle2 className="h-4 w-4" aria-hidden />
              Found in your statements ({data.ready.length})
            </h2>
            <button type="button" className={primaryBtn} onClick={openDialog} disabled={busy}>
              Confirm all {data.ready.length}
            </button>
          </div>
          <ul className="mt-2 space-y-1 text-sm">
            {data.ready.map((g) => (
              <li key={g.order.id} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span>
                  <strong>{g.order.orderNumber}</strong> · {g.order.customerName}
                </span>
                <span className="text-emerald-900 dark:text-emerald-200">
                  {peso(g.receivedCentavos)}
                  {g.lines.length > 1 ? ` in ${g.lines.length} transfers` : ""}
                  {g.receivedCentavos > g.order.dueCentavos ? ` (${peso(g.receivedCentavos - g.order.dueCentavos)} over)` : ""}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-emerald-900/80 dark:text-emerald-200/80">
            Read from the statements you uploaded. Nothing is marked paid until you confirm.
          </p>
        </div>
      )}

      {dialogOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="confirm-all-title">
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-card p-4 shadow-xl">
            <h2 id="confirm-all-title" className="text-base font-semibold">
              Confirm these payments?
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Untick any you want to check first. Each ticked order is marked paid and the buyer is told.</p>
            <ul className="mt-3 divide-y divide-border">
              {data.ready.map((g) => (
                <li key={g.order.id} className="py-2">
                  <label className="flex cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4"
                      checked={ticked.has(g.order.id)}
                      onChange={(e) =>
                        setTicked((s) => {
                          const next = new Set(s);
                          if (e.target.checked) next.add(g.order.id);
                          else next.delete(g.order.id);
                          return next;
                        })
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex justify-between gap-2 text-sm">
                        <span>
                          <strong>{g.order.orderNumber}</strong> · {g.order.customerName}
                        </span>
                        <span>{peso(g.receivedCentavos)}</span>
                      </span>
                      {g.lines.map((l) => (
                        <LineFacts key={l.id} line={l} />
                      ))}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" className={secondaryBtn} onClick={() => setDialogOpen(false)} disabled={busy}>
                Cancel
              </button>
              <button type="button" className={primaryBtn} disabled={busy || ticked.size === 0} onClick={() => void confirm([...ticked])}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                Confirm {ticked.size}
              </button>
            </div>
          </div>
        </div>
      )}

      {(data.partial.length > 0 || data.review.length > 0) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-400/30 dark:bg-amber-500/10">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-amber-950 dark:text-amber-100">
            <AlertTriangle className="h-4 w-4" aria-hidden />
            Payments to check ({data.partial.length + data.review.length})
          </h2>
          <ul className="mt-2 divide-y divide-amber-200/70 dark:divide-amber-400/20">
            {data.partial.map((g) => (
              <li key={g.order.id} className="py-2 text-sm">
                <p>
                  <strong>{g.order.orderNumber}</strong> · {peso(g.receivedCentavos)} of {peso(g.order.dueCentavos)} received.{" "}
                  {peso(g.order.dueCentavos - g.receivedCentavos)} still due.
                </p>
                {g.lines.map((l) => (
                  <LineFacts key={l.id} line={l} />
                ))}
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <button type="button" className={secondaryBtn} disabled={busy} onClick={() => void confirm([g.order.id])}>
                    Confirm as paid anyway
                  </button>
                </div>
              </li>
            ))}
            {data.review.map(({ line, candidates }) => (
              <li key={line.id} className="space-y-1 py-2 text-sm">
                <p>
                  <strong>{peso(line.amountCentavos)}</strong> — {reasonText(line, candidates)}
                </p>
                <LineFacts line={line} />
                <div className="flex flex-wrap items-center gap-1.5">
                  {linkControls(line, candidates)}
                  {line.reviewReason === "rejected_by_seller" ? (
                    <button type="button" className={quietBtn} disabled={busy} onClick={() => void decide(line.id, { action: "undo" })}>
                      Undo
                    </button>
                  ) : null}
                  <button type="button" className={quietBtn} disabled={busy} onClick={() => void decide(line.id, { action: "ignore" })}>
                    Not an order payment
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.unmatched.length > 0 && (
        <details className="rounded-xl border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">Incoming payments with no order found ({data.unmatched.length})</summary>
          <p className="mt-1 text-xs text-muted-foreground">From the last 30 days of your uploaded statements. Older ones stay in your reports.</p>
          <ul className="mt-2 divide-y divide-border">
            {data.unmatched.map((line) => (
              <li key={line.id} className="space-y-1 py-2 text-sm">
                <p>
                  <strong>{peso(line.amountCentavos)}</strong>
                </p>
                <LineFacts line={line} />
                <div className="flex flex-wrap items-center gap-1.5">
                  {linkControls(line, [])}
                  <button type="button" className={quietBtn} disabled={busy} onClick={() => void decide(line.id, { action: "ignore" })}>
                    Not an order payment
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
