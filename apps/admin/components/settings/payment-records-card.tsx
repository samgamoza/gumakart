"use client";

/**
 * Phase 36a: Settings → Payments → Payment records. The seller uploads a GCash / Maya / bank statement
 * (CSV); GumaPay keeps only incoming payments. Matching them to orders comes in 36b, so this card says
 * only what it does today.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { SettingsCard } from "@/components/settings/settings-forms";

type Account = { key: "gcash" | "maya" | "bank"; label: string };
type Skipped = { reason: string; count: number; rows: number[] };
type ImportRow = {
  id: string;
  accountKey: string;
  fileName: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  rowsRead: number;
  rowsSaved: number;
  rowsDuplicate: number;
  rowsSkipped: number;
  outgoingDropped: number;
  skippedReasons: Skipped[];
  createdAt: string;
};

type ColumnMap = {
  date?: string;
  time?: string;
  amount?: string;
  credit?: string;
  debit?: string;
  direction?: string;
  reference?: string;
  description?: string;
  name?: string;
  counterpartyAccount?: string;
  balance?: string;
  dateOrder?: "ymd" | "mdy" | "dmy";
  amountStyle?: "dot" | "comma" | "auto";
};

type Mapping = { headers: string[]; sample: string[][]; map: ColumnMap; problem: string | null };

type ImportResponse =
  | { ok: true; status: "imported"; rowsRead: number; rowsSaved: number; rowsDuplicate: number; rowsSkipped: number; outgoingDropped: number; skipped: Skipped[]; matching?: { proposed: number; partial: number; review: number } | null }
  | { ok: true; status: "needs_mapping"; headers: string[]; sample: string[][]; suggested: ColumnMap; problem: string | null }
  | { ok: true; status: "already_imported"; importedAt: string | null }
  | { ok: false; status?: "error"; message?: string; error?: string };

const SKIP_TEXT: Record<string, string> = {
  bad_date: "date couldn't be read",
  bad_amount: "amount couldn't be read",
  zero_amount: "amount was zero",
  no_direction: "couldn't tell money in from money out",
};

const COLUMN_FIELDS: Array<{ key: keyof ColumnMap; label: string; hint?: string }> = [
  { key: "date", label: "Date", hint: "required" },
  { key: "time", label: "Time", hint: "if it's a separate column" },
  { key: "amount", label: "Amount", hint: "one amount column" },
  { key: "direction", label: "Money in / out", hint: "e.g. Type, DR/CR (with one amount column)" },
  { key: "credit", label: "Money in", hint: "or separate in/out columns" },
  { key: "debit", label: "Money out" },
  { key: "reference", label: "Reference no." },
  { key: "description", label: "Description / message" },
  { key: "name", label: "Sender name" },
  { key: "counterpartyAccount", label: "Sender number", hint: "we keep the last 4 digits only" },
  { key: "balance", label: "Balance" },
];

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila" });
}

function skippedLine(skipped: Skipped[]): string {
  return skipped.map((s) => `${s.count} ${SKIP_TEXT[s.reason] ?? s.reason} (row ${s.rows.join(", ")}${s.count > s.rows.length ? ", …" : ""})`).join("; ");
}

export function PaymentRecordsCard() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [imports, setImports] = useState<ImportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [accountKey, setAccountKey] = useState<string>("");
  const [file, setFile] = useState<File | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/gumapay/statements");
    const data = (await res.json().catch(() => null)) as { ok: boolean; accounts?: Account[]; imports?: ImportRow[]; error?: string } | null;
    if (!res.ok || !data?.ok) {
      setError(data?.error ?? "Could not load payment records.");
    } else {
      setAccounts(data.accounts ?? []);
      setImports(data.imports ?? []);
      setAccountKey((current) => current || data.accounts?.[0]?.key || "");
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

  async function upload(map: ColumnMap | null) {
    if (!file || !accountKey) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const form = new FormData();
    form.set("file", file);
    form.set("accountKey", accountKey);
    if (map) form.set("columnMap", JSON.stringify(map));
    const res = await fetch("/api/gumapay/statements", { method: "POST", body: form });
    const data = (await res.json().catch(() => null)) as ImportResponse | null;
    setBusy(false);
    if (!data || !data.ok) {
      setError((data && !data.ok && (data.message ?? data.error)) || "Could not import this statement.");
      return;
    }
    if (data.status === "needs_mapping") {
      setMapping({ headers: data.headers, sample: data.sample, map: data.suggested, problem: data.problem });
      return;
    }
    if (data.status === "already_imported") {
      setError(`This file was already imported${data.importedAt ? ` on ${formatDate(data.importedAt)}` : ""}.`);
      reset();
      return;
    }
    const parts = [`${data.rowsRead} lines read`, `${data.rowsSaved} incoming payments saved`];
    if (data.rowsDuplicate) parts.push(`${data.rowsDuplicate} already imported`);
    if (data.outgoingDropped) parts.push(`${data.outgoingDropped} outgoing lines not kept`);
    if (data.rowsSkipped) parts.push(`${data.rowsSkipped} skipped: ${skippedLine(data.skipped)}`);
    // Phase 36b: matching runs right after the import.
    const found = data.matching ? data.matching.proposed + data.matching.partial + data.matching.review : 0;
    if (found) parts.push(`${found} to check in Orders → To confirm`);
    setMessage(parts.join(" · "));
    reset();
    await load();
  }

  async function remove(row: ImportRow) {
    if (!window.confirm(`Delete "${row.fileName ?? "this statement"}" and its ${row.rowsSaved} saved payments?`)) return;
    setError(null);
    const res = await fetch(`/api/gumapay/statements/${row.id}`, { method: "DELETE" });
    const data = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
    if (!res.ok || !data?.ok) {
      setError(data?.error ?? "Could not delete this statement.");
      return;
    }
    await load();
  }

  const accountLabel = (key: string) => accounts.find((a) => a.key === key)?.label ?? key;

  return (
    <SettingsCard title="Payment records">
      <p className="text-sm text-muted-foreground">
        Upload a statement from your GCash, Maya or bank account (CSV). We keep only the money that came in,
        not your other spending, so we can find buyers&apos; payments. Next, payments found here will show on
        the matching order for you to confirm.
      </p>

      {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      {message ? <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</p> : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Add your GCash, Maya or bank account above and save, then upload its statement here.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="text-sm">
            Account
            <select
              className="mt-1 h-10 w-full rounded-lg border bg-background px-3"
              value={accountKey}
              onChange={(e) => {
                setAccountKey(e.target.value);
                setMapping(null);
              }}
            >
              {accounts.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Statement file (CSV, up to 2 MB)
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
            disabled={!file || busy || Boolean(mapping)}
            onClick={() => void upload(null)}
            className="h-10 rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white disabled:opacity-50"
          >
            {busy && !mapping ? "Reading…" : "Upload"}
          </button>
        </div>
      )}

      {mapping ? (
        <div className="space-y-3 rounded-xl border border-border p-4">
          <div>
            <p className="font-medium">Which column is which?</p>
            <p className="text-xs text-muted-foreground">We remember this for the next file from this account with the same columns.</p>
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
            {COLUMN_FIELDS.map((field) => (
              <label key={field.key} className="text-sm">
                {field.label}
                {field.hint ? <span className="ml-1 text-xs text-muted-foreground">({field.hint})</span> : null}
                <select
                  className="mt-1 h-9 w-full rounded-lg border bg-background px-2"
                  value={(mapping.map[field.key] as string | undefined) ?? ""}
                  onChange={(e) =>
                    setMapping((m) => (m ? { ...m, map: { ...m.map, [field.key]: e.target.value || undefined } } : m))
                  }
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
                onChange={(e) =>
                  setMapping((m) => (m ? { ...m, map: { ...m.map, dateOrder: (e.target.value || undefined) as ColumnMap["dateOrder"] } } : m))
                }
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
                onChange={(e) =>
                  setMapping((m) => (m ? { ...m, map: { ...m.map, amountStyle: e.target.value as ColumnMap["amountStyle"] } } : m))
                }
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
                <th className="py-1 pr-3 font-medium">Account</th>
                <th className="py-1 pr-3 font-medium">Dates</th>
                <th className="py-1 pr-3 font-medium">Saved</th>
                <th className="py-1 font-medium" />
              </tr>
            </thead>
            <tbody>
              {imports.map((row) => (
                <tr key={row.id} className="border-t align-top">
                  <td className="py-2 pr-3">
                    {row.fileName ?? "Statement"}
                    <div className="text-xs text-muted-foreground">Uploaded {formatDate(row.createdAt)}</div>
                  </td>
                  <td className="py-2 pr-3">{accountLabel(row.accountKey)}</td>
                  <td className="py-2 pr-3">
                    {formatDate(row.periodStart)} – {formatDate(row.periodEnd)}
                  </td>
                  <td className="py-2 pr-3">
                    {row.rowsSaved} payments
                    {row.rowsDuplicate || row.rowsSkipped ? (
                      <div className="text-xs text-muted-foreground">
                        {row.rowsDuplicate ? `${row.rowsDuplicate} already imported` : ""}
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
  );
}
