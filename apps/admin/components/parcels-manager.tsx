"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { Card } from "@gumakart/ui";
import { COURIERS } from "@gumakart/db/couriers";
import { useShopRole } from "@/lib/use-shop-role";
import { ShipmentSummary, WaybillEditor, WaybillFields, type ShipmentView } from "@/components/parcel-tracking";

type Filter = "all" | "attention";

const EXCEPTION_HINT: Record<string, string> = {
  registration_failed: "Tracking couldn't be set up. Check the waybill, then Retry.",
  no_first_scan: "The courier hasn't scanned it yet. Check it was dropped off or picked up.",
  stale: "No new update from the courier. This is a missing update, not a confirmed problem.",
  courier_issue: "The courier reported something (delay, damage, loss or a cancelled shipment). Open the timeline, then contact the courier.",
  registration_slow: "Tracking is taking longer than usual to set up. It retries on its own; if it doesn't start, check the waybill.",
  failed_attempt: "The rider couldn't deliver. Message the buyer to confirm the address and phone.",
  returned: "On its way back to you. Talk to the buyer before re-sending.",
};

/**
 * Parcel tracking Phase 1: every parcel in one place — order parcels and standalone ones (sales closed in
 * chat) — with the "Needs attention" filter and quick entry.
 */
export function ParcelsManager() {
  const perms = useShopRole();
  const canEdit = perms.can("orders.fulfil");
  const [filter, setFilter] = useState<Filter>("all");
  const [list, setList] = useState<ShipmentView[]>([]);
  /** Needs attention, from /api/shipments?filter=exceptions (covers parcels older than the newest 200). */
  const [attention, setAttention] = useState<ShipmentView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ sellerReference: "", courierCode: COURIERS[0]!.code, trackingNumber: "" });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [res, resX] = await Promise.all([fetch("/api/shipments"), fetch("/api/shipments?filter=exceptions")]);
      const [data, dataX] = await Promise.all([res.json(), resX.json()]);
      if (data.ok && dataX.ok) {
        setList(data.shipments);
        setAttention(dataX.shipments);
        setError(null);
      } else setError(data.error ?? dataX.error ?? "Could not load parcels.");
    } catch {
      setError("No connection. Pull to refresh when you're back online.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    try {
      if (new URLSearchParams(window.location.search).get("filter") === "attention") setFilter("attention");
    } catch {
      /* non-browser */
    }
  }, [load]);

  const visible = filter === "attention" ? attention : list;

  function replace(id: string, next: ShipmentView | null) {
    const swap = (l: ShipmentView[]) => (next ? l.map((s) => (s.id === id ? next : s)) : l.filter((s) => s.id !== id));
    setList(swap);
    setAttention((a) => swap(a).filter((s) => s.exception));
  }

  async function addParcel() {
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch("/api/shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!data.ok || !data.shipment) {
        setFormError(data.error ?? "Could not save the parcel.");
        return;
      }
      setNotice(data.created ? `Parcel ${data.shipment.trackingNumber} added. Copy the tracking link to send it.` : "That waybill is already here.");
      setForm({ sellerReference: "", courierCode: form.courierCode, trackingNumber: "" });
      setAdding(false);
      setList((l) => [data.shipment, ...l.filter((s) => s.id !== data.shipment.id)]);
    } catch {
      setFormError("No connection. Your details are still here — try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "attention"] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`inline-flex min-h-[40px] items-center rounded-full px-4 text-sm font-semibold ${
              filter === f ? "bg-violet-600 text-white" : "bg-card text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:text-slate-300 dark:ring-white/10"
            }`}
          >
            {f === "all" ? "All parcels" : "Needs attention"}
            {f === "attention" && attention.length > 0 ? <span className={`ml-1.5 rounded-full px-1.5 text-xs font-bold ${filter === f ? "bg-white/25" : "bg-amber-100 text-amber-900"}`}>{attention.length}</span> : null}
          </button>
        ))}
        {canEdit ? (
          <button
            type="button"
            onClick={() => setAdding((a) => !a)}
            className="ml-auto inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-violet-600 px-3 text-sm font-semibold text-white hover:bg-violet-700"
            data-testid="add-parcel"
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add parcel
          </button>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">
        {filter === "attention"
          ? "No first scan after 2 days, no courier update for a while, courier-reported issues, failed delivery attempts, returns, and tracking that couldn't be set up."
          : "Parcels from your orders, plus ones you sold in chat. Send the buyer the tracking link — no storefront or checkout needed."}
      </p>

      {adding ? (
        <Card className="space-y-3 p-4" data-testid="quick-parcel">
          <p className="text-sm font-semibold">Parcel for a sale outside GumaKart</p>
          <label className="block text-xs font-medium text-muted-foreground" htmlFor="parcel-ref">
            Your reference (only you see this)
            <input
              id="parcel-ref"
              value={form.sellerReference}
              onChange={(e) => setForm((f) => ({ ...f, sellerReference: e.target.value }))}
              maxLength={120}
              placeholder="e.g. Ana — 2 shirts (Messenger)"
              className="mt-1 h-10 w-full rounded-lg border border-border bg-card px-2 text-sm text-foreground"
            />
          </label>
          <WaybillFields idPrefix="parcel-new" courierCode={form.courierCode} trackingNumber={form.trackingNumber} onChange={(n) => setForm((f) => ({ ...f, ...n }))} />
          {formError ? <p className="text-sm text-rose-700 dark:text-rose-300" role="alert">{formError}</p> : null}
          <div className="flex gap-2">
            <button type="button" onClick={addParcel} disabled={saving} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              Save and get tracking link
            </button>
            <button type="button" onClick={() => setAdding(false)} className="inline-flex min-h-[44px] items-center rounded-xl px-3 text-sm font-medium text-muted-foreground hover:bg-muted">
              Cancel
            </button>
          </div>
        </Card>
      ) : null}

      {notice ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-100" role="status">{notice}</p> : null}
      {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-900" role="alert">{error}</p> : null}

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading parcels…
        </p>
      ) : visible.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          {filter === "attention" ? "Nothing needs a look. Nice." : "No parcels yet. Add a waybill on an order, or add a parcel for a sale you closed in chat."}
        </Card>
      ) : (
        <ul className="space-y-3">
          {visible.map((s) => (
            <li key={s.id}>
              <Card className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {s.orderId ? (
                    <Link href={`/orders?order=${s.orderId}`} className="font-semibold text-violet-700 underline-offset-2 hover:underline dark:text-violet-300">
                      Order {s.orderNumber ?? ""}
                    </Link>
                  ) : (
                    <span className="font-semibold">{s.sellerReference || "Parcel (no order)"}</span>
                  )}
                  {!s.orderId ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-white/10 dark:text-slate-300">Sold in chat</span> : null}
                </div>
                {s.exception ? <p className="text-xs text-amber-900 dark:text-amber-100">{EXCEPTION_HINT[s.exception.kind] ?? s.exception.label}</p> : null}
                {fixing === s.id && !s.orderId ? (
                  <WaybillEditor
                    shipmentId={s.id}
                    initial={{ courierCode: s.courierCode, trackingNumber: s.trackingNumber }}
                    onSaved={(next) => {
                      setList((l) => [next, ...l.filter((x) => x.id !== s.id && x.id !== next.id)]);
                      setAttention((a) => [...(next.exception ? [next] : []), ...a.filter((x) => x.id !== s.id && x.id !== next.id)]);
                      setFixing(null);
                      setNotice(`Waybill corrected to ${next.trackingNumber}. The old tracking link now shows the new one.`);
                    }}
                    onCancel={() => setFixing(null)}
                  />
                ) : (
                  <ShipmentSummary
                    shipment={s}
                    canEdit={canEdit}
                    onChanged={(next) => replace(s.id, next)}
                    onFix={s.orderId ? undefined : () => setFixing(s.id)}
                  />
                )}
                {s.orderId && canEdit ? (
                  <p className="text-xs text-muted-foreground">
                    To change this waybill, open the <Link href={`/orders?order=${s.orderId}`} className="underline">order</Link> and use Fix waybill.
                  </p>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
