"use client";

/**
 * Phase 36d: Reports → Payment reconciliation (labelled "GumaPay", decision D1). For the chosen period,
 * account and branch: orders paid (or to be paid) by e-wallet or bank and how each was confirmed,
 * incoming statement lines, and COD parcels. Download as CSV, or save a copy that never changes.
 * Hidden for shops with no e-wallet, bank or COD orders.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Card } from "@gumakart/ui";
import {
  RECON_COD_CATEGORIES,
  RECON_COD_LABELS,
  RECON_LINE_CATEGORIES,
  RECON_LINE_LABELS,
  RECON_ORDER_CATEGORIES,
  RECON_ORDER_LABELS,
  RECON_ORDER_TO_CHECK,
  type ReconBucket,
  type ReconGroup,
  type ReconciliationReport,
} from "@gumakart/gumapay";
import { peso } from "@/components/gumapay/statement-match-line";

type Branch = { id: string; name: string };
type LiveResponse = { ok: boolean; enabled?: boolean; label?: string; branches?: Branch[]; report?: ReconciliationReport; error?: string };
type Run = {
  id: string;
  periodFrom: string;
  periodTo: string;
  periodLabel: string;
  account: string | null;
  locationId: string | null;
  rowCount: number;
  createdByName: string | null;
  createdAt: string;
};

const ACCOUNTS: Array<{ value: string; label: string }> = [
  { value: "all", label: "All accounts" },
  { value: "gcash", label: "GCash" },
  { value: "maya", label: "Maya" },
  { value: "bank", label: "Bank" },
];
const ACCOUNT_LABEL: Record<string, string> = { gcash: "GCash", maya: "Maya", bank: "Bank" };

// Categories that ask the seller to look.
const ORDER_TONE: Partial<Record<string, string>> = { partial: "text-amber-300", reversed: "text-red-300", waiting: "text-sky-300" };
const LINE_TONE: Partial<Record<string, string>> = { review: "text-amber-300", unmatched: "text-amber-300", reversed: "text-red-300" };
const COD_TONE: Partial<Record<string, string>> = { short: "text-amber-300", overdue: "text-red-300" };

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function Totals<K extends string>({
  title,
  keys,
  labels,
  buckets,
  tone,
}: {
  title: string;
  keys: readonly K[];
  labels: Record<K, string>;
  buckets: Record<K, ReconBucket> & { all: ReconBucket };
  tone: Partial<Record<string, string>>;
}) {
  const all = buckets.all;
  return (
    <div>
      <p className="text-sm font-medium">
        {title} <span className="text-muted-foreground">· {all.count} · {peso(all.centavos)}</span>
      </p>
      <table className="mt-1 w-full text-sm">
        <tbody>
          {keys
            .filter((k) => buckets[k].count > 0)
            .map((k) => (
              <tr key={k} className="border-t border-white/5">
                <td className={`py-1 pr-2 ${tone[k] ?? ""}`}>{labels[k]}</td>
                <td className="py-1 pr-2 text-right tabular-nums text-muted-foreground">{buckets[k].count}</td>
                <td className="py-1 text-right tabular-nums">{peso(buckets[k].centavos)}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {all.count === 0 ? <p className="text-xs text-muted-foreground">None in this period.</p> : null}
    </div>
  );
}

function GroupTable({ title, groups }: { title: string; groups: ReconGroup[] }) {
  return (
    <div className="overflow-x-auto">
      <p className="text-sm font-medium">{title}</p>
      <table className="mt-1 w-full min-w-[520px] text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="py-1 text-left font-normal"></th>
            <th className="py-1 text-right font-normal">Orders</th>
            <th className="py-1 text-right font-normal">From statement</th>
            <th className="py-1 text-right font-normal">By hand</th>
            <th className="py-1 text-right font-normal">Not paid yet</th>
            <th className="py-1 text-right font-normal">To check</th>
            <th className="py-1 text-right font-normal">Total</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const o = g.orders;
            const toCheck = RECON_ORDER_TO_CHECK.reduce((n, c) => n + o[c].count, 0);
            return (
              <tr key={g.key ?? "none"} className="border-t border-white/5">
                <td className="py-1 pr-2">{g.label}</td>
                <td className="py-1 text-right tabular-nums">{o.all.count}</td>
                <td className="py-1 text-right tabular-nums">{o.statement.count}</td>
                <td className="py-1 text-right tabular-nums">{o.by_hand.count}</td>
                <td className="py-1 text-right tabular-nums">{o.unpaid.count}</td>
                <td className={`py-1 text-right tabular-nums ${toCheck ? "text-amber-300" : ""}`}>{toCheck}</td>
                <td className="py-1 text-right tabular-nums">{peso(o.all.centavos)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ReportView({ report }: { report: ReconciliationReport }) {
  const t = report.totals;
  const attention = report.rows.orders.filter((o) => RECON_ORDER_TO_CHECK.includes(o.category));
  const showBranches = report.byBranch.some((g) => g.key !== null);
  return (
    <div className="mt-4 space-y-5">
      <div className="grid gap-5 md:grid-cols-3">
        <Totals title="Orders paid by e-wallet or bank" keys={RECON_ORDER_CATEGORIES} labels={RECON_ORDER_LABELS} buckets={t.orders} tone={ORDER_TONE} />
        {report.omitted.some((o) => o.section === "lines") ? null : (
          <Totals title="Incoming statement lines" keys={RECON_LINE_CATEGORIES} labels={RECON_LINE_LABELS} buckets={t.lines} tone={LINE_TONE} />
        )}
        {report.omitted.some((o) => o.section === "cod") ? null : (
          <div>
            <Totals title="COD parcels delivered" keys={RECON_COD_CATEGORIES} labels={RECON_COD_LABELS} buckets={t.cod} tone={COD_TONE} />
            {t.cod.all.count > 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Remitted {peso(t.cod.remittedCentavos)} · fees {peso(t.cod.feesCentavos)}
                {t.cod.shortCentavos > 0 ? <span className="text-amber-300"> · short {peso(t.cod.shortCentavos)}</span> : null}
              </p>
            ) : null}
          </div>
        )}
      </div>
      {report.omitted.map((o) => (
        <p key={o.section} className="text-xs text-muted-foreground">
          {o.reason}
        </p>
      ))}

      {attention.length > 0 ? (
        <div className="rounded-lg border border-amber-400/30 bg-amber-500/5 p-3">
          <p className="text-sm font-medium">To check ({attention.length})</p>
          <ul className="mt-2 space-y-1 text-sm">
            {attention.slice(0, 20).map((o) => (
              <li key={o.orderId}>
                <Link href={`/orders?order=${o.orderId}`} className="text-violet-300 hover:underline">
                  {o.orderNumber}
                </Link>{" "}
                <span className="text-muted-foreground">
                  · {RECON_ORDER_LABELS[o.category]} · {peso(o.foundCentavos)} found of {peso(o.dueCentavos)}
                </span>
              </li>
            ))}
          </ul>
          {attention.length > 20 ? <p className="mt-2 text-xs text-muted-foreground">Showing 20. Download the CSV for all of them.</p> : null}
        </div>
      ) : null}

      {showBranches ? <GroupTable title="By branch" groups={report.byBranch} /> : null}
      {report.byCashier.length > 0 ? <GroupTable title="By cashier (POS sales)" groups={report.byCashier} /> : null}
    </div>
  );
}

export function PaymentReconciliationReport({ query }: { query: string }) {
  const [account, setAccount] = useState("all");
  const [location, setLocation] = useState("all");
  const [data, setData] = useState<LiveResponse | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [saved, setSaved] = useState<{ run: Run; report: ReconciliationReport } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const filterQuery = `${query}&account=${account}&location=${location}`;

  const load = useCallback(async () => {
    const res = await fetch(`/api/gumapay/reconciliation?${filterQuery}`, { cache: "no-store" });
    setData((await res.json().catch(() => ({ ok: false, error: "Could not load the report." }))) as LiveResponse);
  }, [filterQuery]);
  const loadRuns = useCallback(async () => {
    const res = await fetch("/api/gumapay/reconciliation/runs", { cache: "no-store" });
    const body = (await res.json().catch(() => null)) as { ok: boolean; runs?: Run[] } | null;
    if (body?.ok && body.runs) setRuns(body.runs);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  async function save() {
    setBusy(true);
    setMessage(null);
    const params = Object.fromEntries(new URLSearchParams(filterQuery));
    const res = await fetch("/api/gumapay/reconciliation/runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params) });
    const body = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
    setBusy(false);
    setMessage(body?.ok ? "Saved. This copy keeps today's numbers even if a payment is confirmed or undone later." : (body?.error ?? "Could not save the report."));
    await loadRuns();
  }

  async function open(id: string) {
    const res = await fetch(`/api/gumapay/reconciliation/runs/${id}`, { cache: "no-store" });
    const body = (await res.json().catch(() => null)) as { ok: boolean; run?: Run; report?: ReconciliationReport } | null;
    if (body?.ok && body.run && body.report) setSaved({ run: body.run, report: body.report });
  }

  if (!data) return null;
  if (data.ok && !data.enabled) return null;

  const branches = data.branches ?? [];
  const branchName = (id: string | null) => (id ? (branches.find((b) => b.id === id)?.name ?? "A branch") : null);

  return (
    <section id="payment-reconciliation">
      <Card className="p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">
            Payment reconciliation <span className="ml-1 rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-violet-300">GumaPay</span>
          </h2>
          <span className="text-xs text-muted-foreground">{saved ? `Saved copy · ${saved.run.periodLabel}` : data.label}</span>
        </div>

        {saved ? (
          <>
            <p className="mt-2 text-sm text-muted-foreground">
              Saved {when(saved.run.createdAt)}
              {saved.run.createdByName ? ` by ${saved.run.createdByName}` : ""} · {saved.run.account ? ACCOUNT_LABEL[saved.run.account] : "All accounts"}
              {saved.run.locationId ? ` · ${branchName(saved.run.locationId)}` : ""}. The numbers are as they were then.
            </p>
            <div className="mt-2 flex flex-wrap gap-3 text-sm">
              <button type="button" className="text-violet-300 hover:underline" onClick={() => setSaved(null)}>
                ← Back to the live report
              </button>
              <a className="text-violet-300 hover:underline" href={`/api/gumapay/reconciliation/runs/${saved.run.id}?format=csv`}>
                Download CSV
              </a>
            </div>
            <ReportView report={saved.report} />
          </>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <select className="rounded-md border border-white/10 bg-transparent px-2 py-1" value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Account">
                {ACCOUNTS.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
              {branches.length > 1 ? (
                <select className="rounded-md border border-white/10 bg-transparent px-2 py-1" value={location} onChange={(e) => setLocation(e.target.value)} aria-label="Branch">
                  <option value="all">All branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              ) : null}
              <a className="ml-auto text-violet-300 hover:underline" href={`/api/gumapay/reconciliation?${filterQuery}&format=csv`} data-testid="recon-csv">
                Download CSV
              </a>
              <button type="button" className="text-violet-300 hover:underline disabled:opacity-50" onClick={() => void save()} disabled={busy || !data.ok}>
                {busy ? "Saving…" : "Save this report"}
              </button>
            </div>
            {message ? <p className="mt-2 text-xs text-muted-foreground">{message}</p> : null}
            {!data.ok ? <p className="mt-3 text-sm text-red-400">{data.error}</p> : data.report ? <ReportView report={data.report} /> : null}
          </>
        )}

        {runs.length > 0 ? (
          <div className="mt-5 border-t border-white/10 pt-3">
            <p className="text-sm font-medium">Saved reports</p>
            <ul className="mt-1 space-y-1 text-sm">
              {runs.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {r.periodLabel} · {r.account ? ACCOUNT_LABEL[r.account] : "All accounts"}
                    {r.locationId ? ` · ${branchName(r.locationId)}` : ""}
                    <span className="text-muted-foreground">
                      {" "}
                      · saved {when(r.createdAt)}
                      {r.createdByName ? ` by ${r.createdByName}` : ""}
                    </span>
                  </span>
                  <span className="flex gap-3">
                    <button type="button" className="text-violet-300 hover:underline" onClick={() => void open(r.id)}>
                      View
                    </button>
                    <a className="text-violet-300 hover:underline" href={`/api/gumapay/reconciliation/runs/${r.id}?format=csv`}>
                      CSV
                    </a>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>
    </section>
  );
}
