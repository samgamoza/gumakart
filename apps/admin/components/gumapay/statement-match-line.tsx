"use client";

import { AlertTriangle, CheckCircle2 } from "lucide-react";

/** Phase 36b: the payment found in the shop's statement for one order, as the order list sends it. */
export interface StatementMatchView {
  kind: "found" | "partial" | "over" | "reversed";
  receivedCentavos: number;
  dueCentavos: number;
  lineCount: number;
  accountKey: string;
  occurredAt: string;
  reference: string | null;
  viaScreenshotReference: boolean;
}

export function peso(centavos: number): string {
  return `₱${(centavos / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function accountLabel(accountKey: string): string {
  const kind = accountKey.split(":")[0];
  return kind === "maya" ? "Maya" : kind === "bank" ? "bank" : "GCash";
}

export function manilaTime(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** True when the found money covers the order, so Confirm payment is the obvious next step. */
export function statementMatchCovers(match: StatementMatchView | null | undefined): boolean {
  return Boolean(match && (match.kind === "found" || match.kind === "over"));
}

export function StatementMatchLine({ match }: { match: StatementMatchView | null | undefined }) {
  if (!match) return null;
  const where = `your ${accountLabel(match.accountKey)} statement`;
  const ref = match.reference ? `, ref ${match.reference.length > 8 ? `${match.reference.slice(0, 8)}…` : match.reference}` : "";

  let ok = false;
  let title: string;
  let detail: string | null = null;
  if (match.kind === "reversed") {
    title = `This payment was reversed on ${manilaTime(match.occurredAt)}`;
    detail = `${peso(match.receivedCentavos)} went back out of ${where}. Check with the buyer; nothing was changed on the order.`;
  } else if (match.kind === "partial") {
    title = `${peso(match.receivedCentavos)} of ${peso(match.dueCentavos)} received. ${peso(match.dueCentavos - match.receivedCentavos)} still due.`;
    detail = `Found in ${where}.`;
  } else if (match.kind === "over") {
    title = `Received ${peso(match.receivedCentavos)}, order is ${peso(match.dueCentavos)} (${peso(match.receivedCentavos - match.dueCentavos)} over)`;
    detail = `Found in ${where}, ${manilaTime(match.occurredAt)}${ref}.`;
  } else {
    ok = true;
    title =
      match.lineCount > 1
        ? `Paid in ${match.lineCount} transfers, ${peso(match.receivedCentavos)} in total, found in ${where}`
        : `${peso(match.receivedCentavos)} found in ${where}, ${manilaTime(match.occurredAt)}${ref}`;
    detail = match.viaScreenshotReference ? "Matches the buyer's screenshot reference." : null;
  }

  return (
    <div
      className={`mt-2 rounded-md border px-2.5 py-2 text-sm ${
        ok
          ? "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-100"
          : "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-100"
      }`}
      data-testid="statement-match"
      data-kind={match.kind}
      role="status"
    >
      <p className="flex items-start gap-1.5 font-semibold">
        {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
        <span>{title}</span>
      </p>
      {detail ? <p className="mt-0.5 text-xs opacity-90">{detail}</p> : null}
    </div>
  );
}
