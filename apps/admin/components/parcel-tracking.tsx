"use client";

import { useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, Copy, ExternalLink, Loader2, RotateCw } from "lucide-react";
import { COURIERS, DELIVERY_STATUS_LABEL, REGISTRATION_LABEL } from "@gumakart/db/couriers";

/** A parcel as /api/orders and /api/shipments send it (dates are ISO strings). */
export interface ShipmentView {
  id: string;
  orderId: string | null;
  orderNumber: string | null;
  sellerReference: string | null;
  courierCode: string;
  courierName: string;
  trackingNumber: string;
  registrationState: keyof typeof REGISTRATION_LABEL;
  registrationError: string | null;
  deliveryStatus: keyof typeof DELIVERY_STATUS_LABEL;
  statusAt: string | null;
  lastScanAt: string | null;
  lastScanMessage: string | null;
  courierWebsite: string | null;
  exception: { kind: string; label: string } | null;
  trackingUrl: string;
  reply: string;
  createdAt: string;
}

interface EventView {
  occurredAt: string;
  status: keyof typeof DELIVERY_STATUS_LABEL;
  rawStatus: string | null;
  description: string;
  location: string | null;
}

const TONE: Record<ShipmentView["deliveryStatus"], string> = {
  awaiting_first_scan: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200",
  in_transit: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200",
  out_for_delivery: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-200",
  delivered: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200",
  failed_attempt: "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-100",
  returned: "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200",
  unknown: "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200",
};

export function manilaTime(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function StatusChip({ status }: { status: ShipmentView["deliveryStatus"] }) {
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[status]}`}>{DELIVERY_STATUS_LABEL[status]}</span>;
}

function CopyButton({ text, label, testId }: { text: string; label: string; testId?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        } catch {
          window.prompt("Copy this:", text);
        }
      }}
      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold text-foreground hover:bg-muted"
    >
      {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
      {done ? "Copied" : label}
    </button>
  );
}

/** Courier + waybill fields, shared by the order card and quick parcel entry. */
export function WaybillFields({
  courierCode,
  trackingNumber,
  onChange,
  idPrefix,
}: {
  courierCode: string;
  trackingNumber: string;
  onChange: (next: { courierCode: string; trackingNumber: string }) => void;
  idPrefix: string;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
      <label className="text-xs font-medium text-muted-foreground" htmlFor={`${idPrefix}-courier`}>
        Courier
        <select
          id={`${idPrefix}-courier`}
          value={courierCode}
          onChange={(e) => onChange({ courierCode: e.target.value, trackingNumber })}
          className="mt-1 h-10 w-full rounded-lg border border-border bg-card px-2 text-sm text-foreground"
        >
          {COURIERS.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="text-xs font-medium text-muted-foreground" htmlFor={`${idPrefix}-waybill`}>
        Waybill / tracking no.
        <input
          id={`${idPrefix}-waybill`}
          value={trackingNumber}
          onChange={(e) => onChange({ courierCode, trackingNumber: e.target.value })}
          autoComplete="off"
          inputMode="text"
          placeholder="e.g. 780 1234 5678 90"
          className="mt-1 h-10 w-full rounded-lg border border-border bg-card px-2 font-mono text-sm uppercase text-foreground"
        />
      </label>
    </div>
  );
}

/**
 * One parcel: courier, waybill, status, last scan, tracking setup state, copy link / reply, retry,
 * and the scan timeline on demand.
 */
export function ShipmentSummary({
  shipment,
  canEdit,
  onChanged,
  onFix,
  compact = false,
}: {
  shipment: ShipmentView;
  canEdit: boolean;
  onChanged: (next: ShipmentView | null) => void;
  onFix?: () => void;
  compact?: boolean;
}) {
  const s = shipment;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<EventView[] | null>(null);
  const [open, setOpen] = useState(false);

  async function retry() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/shipments/${s.id}/retry`, { method: "POST" });
      const data = await res.json();
      if (!data.ok) setError(data.error ?? "Retry failed.");
      else onChanged(data.shipment);
    } catch {
      setError("No connection. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleTimeline() {
    const next = !open;
    setOpen(next);
    if (next && events === null) {
      try {
        const res = await fetch(`/api/shipments/${s.id}`);
        const data = await res.json();
        setEvents(data.ok ? data.events : []);
      } catch {
        setEvents([]);
      }
    }
  }

  return (
    <div className="rounded-lg border border-border bg-card/60 px-3 py-2 text-sm" data-testid="shipment-summary" data-status={s.deliveryStatus} data-registration={s.registrationState}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-semibold">{s.courierName}</span>
        <span className="font-mono text-xs text-muted-foreground">{s.trackingNumber}</span>
        <StatusChip status={s.deliveryStatus} />
        {s.exception ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
            {s.exception.label}
          </span>
        ) : null}
      </div>
      {s.lastScanAt ? (
        <p className="mt-1 text-xs text-muted-foreground">
          {manilaTime(s.lastScanAt)} · {s.lastScanMessage}
        </p>
      ) : null}
      {s.registrationState !== "registered" ? (
        <p className={`mt-1 text-xs ${s.registrationState === "failed" ? "text-rose-700 dark:text-rose-300" : "text-muted-foreground"}`}>
          {REGISTRATION_LABEL[s.registrationState]}
          {s.registrationError ? ` — ${s.registrationError}` : ""}
          {(s.registrationState !== "pending" || s.registrationError) && s.courierWebsite ? (
            <>
              {" "}
              <a href={s.courierWebsite} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-semibold underline underline-offset-2">
                Courier website <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      {error ? <p className="mt-1 text-xs text-rose-700 dark:text-rose-300" role="alert">{error}</p> : null}
      <div className="mt-2 flex flex-wrap gap-1.5">
        <CopyButton text={s.trackingUrl} label="Copy tracking link" testId="copy-tracking-link" />
        <CopyButton text={s.reply} label="Copy reply" />
        {!compact ? (
          <button type="button" onClick={toggleTimeline} className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted-foreground hover:bg-muted" aria-expanded={open}>
            {open ? <ChevronUp className="h-3.5 w-3.5" aria-hidden /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden />}
            Timeline
          </button>
        ) : null}
        {canEdit && s.registrationState === "failed" ? (
          <button type="button" onClick={retry} disabled={busy} className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold hover:bg-muted disabled:opacity-60" data-testid="retry-tracking">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <RotateCw className="h-3.5 w-3.5" aria-hidden />}
            Retry tracking
          </button>
        ) : null}
        {canEdit && onFix ? (
          <button type="button" onClick={onFix} className="inline-flex min-h-[36px] items-center rounded-lg px-2 text-xs font-semibold text-violet-700 hover:bg-muted dark:text-violet-300">
            Fix waybill
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="mt-2 border-t border-border pt-2">
          {events === null ? (
            <p className="text-xs text-muted-foreground">Loading…</p>
          ) : events.length === 0 ? (
            <p className="text-xs text-muted-foreground">No courier scans yet.</p>
          ) : (
            <ol className="space-y-1.5">
              {events.map((e, i) => (
                <li key={`${e.occurredAt}-${i}`} className="text-xs">
                  <span className="text-muted-foreground">{manilaTime(e.occurredAt)}</span> · <span className="font-medium">{DELIVERY_STATUS_LABEL[e.status]}</span> — {e.description}
                  {e.location ? <span className="text-muted-foreground"> · {e.location}</span> : null}
                </li>
              ))}
            </ol>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Add or correct the waybill on an order (or a standalone parcel when `shipmentId` is given). */
export function WaybillEditor({
  orderId,
  shipmentId,
  initial,
  onSaved,
  onCancel,
}: {
  orderId?: string;
  shipmentId?: string;
  initial?: { courierCode: string; trackingNumber: string };
  onSaved: (s: ShipmentView) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(initial ?? { courierCode: COURIERS[0]!.code, trackingNumber: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(orderId ? `/api/orders/${orderId}/shipment` : `/api/shipments/${shipmentId}`, {
        method: orderId ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!data.ok || !data.shipment) setError(data.error ?? "Could not save.");
      else onSaved(data.shipment);
    } catch {
      setError("No connection. Your details are still here — try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-lg border border-violet-200 bg-violet-50/50 p-3 dark:border-violet-400/30 dark:bg-violet-500/5" data-testid="waybill-editor">
      <WaybillFields idPrefix={`wb-${orderId ?? shipmentId}`} courierCode={form.courierCode} trackingNumber={form.trackingNumber} onChange={setForm} />
      {initial ? <p className="mt-2 text-xs text-muted-foreground">Saving a different waybill replaces the old one. Updates for the old number stop showing.</p> : null}
      {error ? <p className="mt-2 text-xs text-rose-700 dark:text-rose-300" role="alert">{error}</p> : null}
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={save} disabled={busy} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-violet-600 px-3 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          Save waybill
        </button>
        <button type="button" onClick={onCancel} className="inline-flex min-h-[40px] items-center rounded-lg px-3 text-sm font-medium text-muted-foreground hover:bg-muted">
          Cancel
        </button>
      </div>
    </div>
  );
}
