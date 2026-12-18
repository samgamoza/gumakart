"use client";

/**
 * Phase 36c: Settings → Payments → Courier COD remittances. The seller uploads a courier's remittance
 * report (CSV); each parcel is matched to a delivered COD order to show whether the cash came back.
 * Orders don't change: a delivered COD order stays paid. Hidden for shops that never had a COD order.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { SettingsCard } from "@/components/settings/settings-forms";

type Courier = { code: string; name: string };
type Skipped = { reason: string; count: number; rows: number[] };
type ImportRow = {
  id: string;
  courier: string;
  fileName: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  rowsRead: number;
  rowsSaved: number;
  rowsDuplicate: number;
  rowsSkipped: number;
  skippedReasons: Skipped[];
  createdAt: string;
};

type RemittanceMap = {
  waybill?: string;
  codAmount?: string;
  fees?: string;
  net?: string;
  date?: string;
  reference?: string;
  dateOrder?: "ymd" | "mdy" | "dmy";
  amountStyle?: "dot" | "comma" | "auto";
};

type Mapping = { headers: string[]; sample: string[][]; map: RemittanceMap; problem: string | null };

type ImportResponse =
  | { ok: true; status: "imported"; rowsRead: number; rowsSaved: number; rowsDuplicate: number; rowsSkipped: number; skipped: Skipped[]; reconcile: { remitted: number; short: number; review: number } }
  | { ok: true; status: "needs_mapping"; headers: string[]; sample: string[][]; suggested: RemittanceMap; problem: string | null }
  | { ok: true; status: "already_imported"; importedAt: string | null }
  | { ok: false; status?: "error"; message?: string; error?: string };

const SKIP_TEXT: Record<string, string> = {
  bad_waybill: "waybill couldn't be read",
  bad_amount: "amount couldn't be read",
  bad_date: "date couldn't be read",
  duplicate_in_file: "waybill listed twice in the file",
};

const FIELDS: Array<{ key: keyof RemittanceMap; label: string; hint?: string }> = [
  { key: "waybill", label: "Waybill / tracking no.", hint: "required" },
  { key: "codAmount", label: "COD amount", hint: "what the courier collected" },
  { key: "fees", label: "Fees", hint: "shipping, COD fee" },
  { key: "net", label: "Net remitted", hint: "what they paid you" },
  { key: "date", label: "Remittance date" },
  { key: "reference", label: "Reference / remarks", hint: "may have your order number" },
];

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" });
}

function skippedLine(skipped: Skipped[]): string {
  return skipped.map((s) => `${s.count} ${SKIP_TEXT[s.reason] ?? s.reason} (row ${s.rows.join(", ")}${s.count > s.rows.length ? ", …" : ""})`).join("; ");
}

export function CodRemittanceCard() {
  const [enabled, setEnabled] = useState(false);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [imports, setImports] = useState<ImportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [courier, setCourier] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/gumapay/cod/remittances");
    const data = (await res.json().catch(() => null)) as { ok: boolean; enabled?: boolean; couriers?: Courier[]; imports?: ImportRow[]; error?: string } | null;
    if (!res.ok || !data?.ok) {
      setError(data?.error ?? "Could not load remittance reports.");
    } else {
      setEnabled(Boolean(data.enabled) || (data.imports?.length ?? 0) > 0);
      setCouriers(data.couriers ?? []);
      setImports(data.imports ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function reset() {
    setFile(null);
    setMapping(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function upload(map: RemittanceMap | null) {
    if (!file || !courier) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const form = new FormData();
    form.set("file", file);
    form.set("courier", courier);
    if (map) form.set("columnMap", JSON.stringify(map));
    const res = await fetch("/api/gumapay/cod/remittances", { method: "POST", body: form });
    const data = (await res.json().catch(() => null)) as ImportResponse | null;
    setBusy(false);
    if (!data || !data.ok) {
      setError((data && !data.ok && (data.message ?? data.error)) || "Could not import this report.");
      return;
    }
    if (data.status === "needs_mapping") {
      setMapping({ headers: data.headers, sample: data.sample, map: data.suggested, problem: data.problem });
      return;
    }
    if (data.status === "already_imported") {
      setError(`This file was already uploaded${data.importedAt ? ` on ${formatDate(data.importedAt)}` : ""}.`);
      reset();
      return;
    }
    const parts = [`${data.rowsRead} parcels read`, `${data.rowsSaved} saved`];
    if (data.rowsDuplicate) parts.push(`${data.rowsDuplicate} already uploaded before`);
    if (data.rowsSkipped) parts.push(`${data.rowsSkipped} skipped: ${skippedLine(data.skipped)}`);
    if (data.reconcile.short) parts.push(`${data.reconcile.short} short`);
    if (data.reconcile.review) parts.push(`${data.reconcile.review} to check in Reports → COD remittance`);
    setMessage(parts.join(" · "));
    reset();
    await load();
  }

  async function remove(row: ImportRow) {
    if (!window.confirm(`Delete "${row.fileName ?? "this report"}"? Its ${row.rowsSaved} parcels will show as not remitted again.`)) return;
    setError(null);
    const res = await fetch(`/api/gumapay/cod/remittances/${row.id}`, { method: "DELETE" });
    const data = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
    if (!res.ok || !data?.ok) {
      setError(data?.error ?? "Could not delete this report.");
      return;
    }
    await load();
  }

  if (loading || !enabled) return null;
  const courierName = (code: string) => couriers.find((c) => c.code === code)?.name ?? code;

  return (
    <div className="mt-6">
    <SettingsCard title="Courier COD remittances">
      <p className="text-sm text-muted-foreground">
        Upload your courier&apos;s COD remittance report (CSV). We check every delivered cash-on-delivery parcel
        against it, so you can see what the courier still owes you, and any parcel paid short. Fees are shown
        separately and never count as short. Your orders don&apos;t change.
      </p>

      {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      {message ? <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</p> : null}

      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="text-sm">
          Courier
          <select
            className="mt-1 h-10 w-full rounded-lg border bg-background px-3"
            value={courier}
            onChange={(e) => {
              setCourier(e.target.value);
              setMapping(null);
            }}
          >
            <option value="">Choose…</option>
            {couriers.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Remittance report (CSV, up to 2 MB)
          <input
            ref={fileInput}
            type="file"
            accept=".csv,text/csv"
            className="mt-1 block w-full text-sm"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setMapping(null);
              setMessage(null);
              setError(null);
            }}
          />
        </label>
        <button
          type="button"
          disabled={!file || !courier || busy || Boolean(mapping)}
          onClick={() => void upload(null)}
          className="h-10 rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy && !mapping ? "Reading…" : "Upload"}
        </button>
      </div>

      {mapping ? (
        <div className="space-y-3 rounded-xl border border-border p-4">
          <div>
            <p className="font-medium">Which column is which?</p>
            <p className="text-xs text-muted-foreground">We remember this for the next report from this courier with the same columns.</p>
          </div>
          {mapping.problem ? <p className="text-sm text-amber-700">{mapping.problem}</p> : null}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr>
                  {mapping.headers.map((h) => (
                    <th key={h} className="border-b px-2 py-1 text-left font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {mapping.sample.map((row, i) => (
                  <tr key={i}>
                    {mapping.headers.map((h, j) => (
                      <td key={h} className="border-b px-2 py-1 text-muted-foreground">{row[j] ?? ""}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {FIELDS.map((field) => (
              <label key={field.key} className="text-sm">
                {field.label}
                {field.hint ? <span className="ml-1 text-xs text-muted-foreground">({field.hint})</span> : null}
                <select
                  className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
                  value={(mapping.map[field.key] as string | undefined) ?? ""}
                  onChange={(e) => setMapping((m) => (m ? { ...m, map: { ...m.map, [field.key]: e.target.value || undefined } } : m))}
                >
                  <option value="">—</option>
                  {mapping.headers.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
              </label>
            ))}
            <label className="text-sm">
              Dates are written as
              <select
                className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
                value={mapping.map.dateOrder ?? ""}
                onChange={(e) => setMapping((m) => (m ? { ...m, map: { ...m.map, dateOrder: (e.target.value || undefined) as RemittanceMap["dateOrder"] } } : m))}
              >
                <option value="">Choose…</option>
                <option value="mdy">Month first (12/18/2026)</option>
                <option value="dmy">Day first (18/12/2026)</option>
                <option value="ymd">Year first (2026-12-18)</option>
              </select>
            </label>
            <label className="text-sm">
              Amounts are written as
              <select
                className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
                value={mapping.map.amountStyle ?? "auto"}
                onChange={(e) => setMapping((m) => (m ? { ...m, map: { ...m.map, amountStyle: e.target.value as RemittanceMap["amountStyle"] } } : m))}
              >
                <option value="auto">Work it out</option>
                <option value="dot">1,250.50</option>
                <option value="comma">1.250,50</option>
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void upload({ amountStyle: "auto", ...mapping.map })}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {busy ? "Importing…" : "Import"}
            </button>
            <button type="button" onClick={reset} className="rounded-lg border px-4 py-2 text-sm">
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {imports.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1 pr-3 font-medium">File</th>
                <th className="py-1 pr-3 font-medium">Courier</th>
                <th className="py-1 pr-3 font-medium">Remitted</th>
                <th className="py-1 pr-3 font-medium">Parcels</th>
                <th className="py-1 font-medium" />
              </tr>
            </thead>
            <tbody>
              {imports.map((row) => (
                <tr key={row.id} className="border-t align-top">
                  <td className="py-2 pr-3">
                    {row.fileName ?? "Remittance report"}
                    <div className="text-xs text-muted-foreground">Uploaded {formatDate(row.createdAt)}</div>
                  </td>
                  <td className="py-2 pr-3">{courierName(row.courier)}</td>
                  <td className="py-2 pr-3">
                    {row.periodStart ? `${formatDate(row.periodStart)} – ${formatDate(row.periodEnd)}` : "—"}
                  </td>
                  <td className="py-2 pr-3">
                    {row.rowsSaved} saved
                    {row.rowsDuplicate || row.rowsSkipped ? (
                      <div className="text-xs text-muted-foreground">
                        {row.rowsDuplicate ? `${row.rowsDuplicate} already uploaded` : ""}
                        {row.rowsDuplicate && row.rowsSkipped ? " · " : ""}
                        {row.rowsSkipped ? `${row.rowsSkipped} skipped` : ""}
                      </div>
                    ) : null}
                  </td>
                  <td className="py-2 text-right">
                    <button type="button" onClick={() => void remove(row)} className="text-xs text-red-700 underline">
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </SettingsCard>
    </div>
  );
}
