"use client";

/**
 * Phase 36c: Reports → COD remittance. What couriers still owe the shop for delivered cash-on-delivery
 * parcels (a receivable, not money GumaPay holds), what they remitted, fees, short parcels and overdue
 * ones, plus remittance lines that need the seller's eye. Hidden for shops that never had a COD order.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Card } from "@gumakart/ui";
import { peso } from "@/components/gumapay/statement-match-line";
import type { CodRemittanceView } from "@/components/gumapay/cod-remittance-line";

type Row = CodRemittanceView & { orderId: string; orderNumber: string };
type ReviewLine = {
  id: string;
  courier: string;
  waybill: string;
  collectedCentavos: number;
  feesCentavos: number;
  remittedAt: string | null;
  reference: string | null;
  status: "unknown" | "not_due";
  orderNumber: string | null;
};
type Report = {
  outstanding: { centavos: number; parcels: number };
  period: { remittedCentavos: number; feesCentavos: number; shortCentavos: number; shortParcels: number; overdueParcels: number; parcels: number };
  rows: Row[];
  review: ReviewLine[];
};
type Response = { ok: boolean; enabled?: boolean; label?: string; report?: Report; error?: string };

const STATUS: Record<CodRemittanceView["status"], { label: string; cls: string }> = {
  expected: { label: "Waiting", cls: "bg-white/10 text-muted-foreground" },
  remitted: { label: "Remitted", cls: "bg-emerald-500/15 text-emerald-300" },
  short: { label: "Short", cls: "bg-amber-500/15 text-amber-300" },
  overdue: { label: "Overdue", cls: "bg-red-500/15 text-red-300" },
  not_due: { label: "Not delivered", cls: "bg-white/5 text-muted-foreground" },
};

const COURIER: Record<string, string> = {
  jnt_ph: "J&T",
  lbc: "LBC",
  flash_ph: "Flash",
  ninjavan_ph: "Ninja Van",
  spx_ph: "SPX",
  bayango: "BayanGo",
  lalamove: "Lalamove",
  grab: "Grab",
  other: "Other",
};

function day(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric" });
}

export function CodRemittanceReport({ query }: { query: string }) {
  const [data, setData] = useState<Response | null>(null);
  const [busyLine, setBusyLine] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/gumapay/cod?${query}`, { cache: "no-store" });
    setData((await res.json().catch(() => ({ ok: false }))) as Response);
  }, [query]);
  useEffect(() => {
    void load();
  }, [load]);

  async function dismiss(id: string) {
    setBusyLine(id);
    await fetch(`/api/gumapay/cod/lines/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "dismiss" }) });
    setBusyLine(null);
    await load();
  }

  if (!data || !data.ok || !data.enabled || !data.report) return null;
  const { outstanding, period, rows, review } = data.report;

  return (
    <section id="cod-remittance">
    <Card className="p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">COD remittance</h2>
        <span className="text-xs text-muted-foreground">Delivered {data.label?.toLowerCase()}</span>
      </div>
      <p className="mt-1 text-sm" data-testid="cod-outstanding">
        Expected from couriers: <span className="font-semibold tabular-nums">{peso(outstanding.centavos)}</span>{" "}
        <span className="text-muted-foreground">({outstanding.parcels} parcel{outstanding.parcels === 1 ? "" : "s"})</span>
      </p>
      <p className="text-xs text-muted-foreground">Cash couriers collected for you and haven&apos;t remitted yet. It&apos;s still with them, not with GumaPay.</p>
      <p className="mt-2 text-sm text-muted-foreground" data-testid="cod-period">
        Remitted: <span className="text-foreground tabular-nums">{peso(period.remittedCentavos)}</span> · Fees deducted:{" "}
        <span className="text-foreground tabular-nums">{peso(period.feesCentavos)}</span>
        {period.shortParcels > 0 ? (
          <>
            {" "}· <span className="text-amber-300">Short: {peso(period.shortCentavos)} on {period.shortParcels} parcel{period.shortParcels === 1 ? "" : "s"}</span>
          </>
        ) : null}
        {period.overdueParcels > 0 ? (
          <>
            {" "}· <span className="text-red-300">Overdue: {period.overdueParcels} parcel{period.overdueParcels === 1 ? "" : "s"}</span>
          </>
        ) : null}
      </p>

      {review.length > 0 ? (
        <div className="mt-4 rounded-lg border border-amber-400/30 bg-amber-500/5 p-3">
          <p className="text-sm font-medium">To check ({review.length})</p>
          <ul className="mt-2 space-y-1.5 text-sm">
            {review.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {COURIER[l.courier] ?? l.courier} {l.waybill} · {peso(l.collectedCentavos)}
                  <span className="text-muted-foreground">
                    {" "}
                    · {l.status === "not_due" ? `for ${l.orderNumber ?? "an order"}, which wasn't delivered (failed or returned)` : "no delivered COD order has this waybill"}
                    {l.reference ? ` · "${l.reference.slice(0, 40)}"` : ""}
                  </span>
                </span>
                <button type="button" disabled={busyLine === l.id} onClick={() => void dismiss(l.id)} className="text-xs underline disabled:opacity-50">
                  Sorted, hide it
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No COD parcels delivered in this period.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm" data-testid="cod-rows">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1 pr-3 font-medium">Order</th>
                <th className="py-1 pr-3 font-medium">Courier</th>
                <th className="py-1 pr-3 font-medium">Delivered</th>
                <th className="py-1 pr-3 text-right font-medium">COD</th>
                <th className="py-1 pr-3 text-right font-medium">Remitted</th>
                <th className="py-1 pr-3 text-right font-medium">Fees</th>
                <th className="py-1 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.orderId} className="border-t border-white/5">
                  <td className="py-1.5 pr-3">
                    <Link href={`/orders?order=${r.orderId}`} className="hover:underline">
                      {r.orderNumber}
                    </Link>
                  </td>
                  <td className="py-1.5 pr-3">{r.courier ? (COURIER[r.courier] ?? r.courier) : "Own rider"}</td>
                  <td className="py-1.5 pr-3">{day(r.deliveredAt)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{peso(r.expectedCentavos)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{r.remittedCentavos === null ? "—" : peso(r.remittedCentavos)}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{r.feesCentavos ? peso(r.feesCentavos) : "—"}</td>
                  <td className="py-1.5">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS[r.status].cls}`}>
                      {r.status === "short" ? `${STATUS.short.label} ${peso(r.shortCentavos)}` : r.status === "remitted" && r.source === "seller" ? "Cash received" : STATUS[r.status].label}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Upload courier remittance reports in{" "}
        <Link href="/settings/payments" className="underline">
          Settings → Payments
        </Link>
        . Delivered COD orders stay paid; this only tracks the cash.
      </p>
    </Card>
    </section>
  );
}
