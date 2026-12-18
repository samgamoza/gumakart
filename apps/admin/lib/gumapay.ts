/**
 * Phase 36a: the one place the admin app talks to GumaPay (docs/PHASE-36-GUMAPAY-SPEC.md).
 * Routes call this facade, never the engine directly, so a standalone GumaPay API could reuse it.
 *
 * Statement import only reads the seller's records and saves incoming payments. Matching (36b) then
 * proposes which order each payment is for; only the seller's Confirm payment marks an order paid.
 * Courier COD remittance reports (36c) are read the same way and only track whether the courier
 * passed the cash on: they never change an order.
 */
import { z } from "zod";
import {
  checkColumnMap,
  checkRemittanceMap,
  normalizeRemittance,
  suggestRemittanceMap,
  type RemittanceColumnMap,
  type RemittanceMapProblem,
  normalizeReference,
  normalizeStatement,
  readStatement,
  sha256Hex,
  suggestColumnMap,
  type ColumnMap,
  type ColumnMapProblem,
} from "@gumakart/gumapay";
import {
  findImportByFile,
  findKnownInboundReferences,
  findSavedColumnMap,
  findSavedMap,
  saveCodRemittanceImport,
  type CodRunResult,
  confirmStatementPayment,
  ignoreStatementLine,
  linkStatementLine,
  listGumapayReceivingAccounts,
  listPaymentReview,
  runPaymentMatching,
  saveStatementImport,
  undoStatementLine,
  type GumapaySkippedSummary,
  type MatchRunResult,
  type PaymentReview,
  isShopBranch,
  type ReconciliationFilter,
} from "@gumakart/db";
import { parseReportRange } from "@/lib/report-range";

export const MAX_STATEMENT_BYTES = 2 * 1024 * 1024;

const header = z.string().trim().min(1).max(120);

export const columnMapSchema = z
  .object({
    date: header,
    time: header.optional(),
    amount: header.optional(),
    credit: header.optional(),
    debit: header.optional(),
    direction: header.optional(),
    reference: header.optional(),
    description: header.optional(),
    name: header.optional(),
    counterpartyAccount: header.optional(),
    balance: header.optional(),
    dateOrder: z.enum(["ymd", "mdy", "dmy"]),
    amountStyle: z.enum(["dot", "comma", "auto"]),
  })
  .strict();

type MappingProblem = ColumnMapProblem | "cannot_tell_direction";

export const MAPPING_PROBLEM_TEXT: Record<MappingProblem, string> = {
  missing_date: "Pick the date column.",
  missing_amount: "Pick the amount column, or the money-in and money-out columns.",
  missing_date_order: "Tell us how the dates are written (for example 12/18/2026 or 18/12/2026).",
  unknown_column: "One of the picked columns isn't in this file.",
  cannot_tell_direction:
    "We can't tell money in from money out. Pick the column that shows it (like Type or DR/CR), or the separate money-in and money-out columns.",
};

export type ImportStatementResult =
  | {
      status: "needs_mapping";
      headers: string[];
      sample: string[][];
      suggested: Partial<ColumnMap>;
      problem: string | null;
    }
  | {
      status: "imported";
      importId: string;
      rowsRead: number;
      rowsSaved: number;
      rowsDuplicate: number;
      rowsSkipped: number;
      outgoingDropped: number;
      skipped: GumapaySkippedSummary[];
      /** 36b: what matching found right after the import (null if it failed; the cron catches up). */
      matching: Pick<MatchRunResult, "proposed" | "partial" | "review"> | null;
    }
  | { status: "already_imported"; importedAt: string | null }
  | { status: "error"; message: string };

function isSpreadsheet(name: string): boolean {
  return /\.(xlsx|xls|xlsm|numbers|ods)$/i.test(name);
}

/**
 * Imports one statement file. When there's no usable column map yet (first file of this layout, or the
 * seller's map has a problem), returns the headers, a few rows and a suggested map for the mapping step.
 */
export async function importStatement(input: {
  tenantId: string;
  userId: string;
  actorLabel: string | null;
  accountKey: string;
  file: File;
  columnMap: ColumnMap | null;
}): Promise<ImportStatementResult> {
  const { file } = input;
  if (isSpreadsheet(file.name)) {
    return { status: "error", message: "Save the file as CSV first (in Excel or Sheets: File → Save as / Download → CSV), then upload that." };
  }
  if (file.size === 0) return { status: "error", message: "This file is empty." };
  if (file.size > MAX_STATEMENT_BYTES) {
    return { status: "error", message: "This file is over 2 MB. Download a shorter date range and upload that." };
  }

  const accounts = await listGumapayReceivingAccounts(input.tenantId);
  if (!accounts.some((a) => a.key === input.accountKey)) {
    return { status: "error", message: "Pick one of your receiving accounts. Add the account in Payments settings first." };
  }

  const text = await file.text();
  if (text.includes("\u0000")) return { status: "error", message: "This doesn't look like a CSV file." };
  const fileSha256 = await sha256Hex(text);
  const existing = await findImportByFile(input.tenantId, fileSha256);
  if (existing) return { status: "already_imported", importedAt: existing.createdAt.toISOString() };

  const table = readStatement(text);
  if (!table || table.rows.length === 0) {
    return { status: "error", message: "We couldn't find a table of transactions in this file." };
  }

  const needsMapping = (problem: MappingProblem | null, current: Partial<ColumnMap> | null = input.columnMap): ImportStatementResult => ({
    status: "needs_mapping",
    headers: table.headers,
    sample: table.rows.slice(0, 5),
    suggested: current ?? suggestColumnMap(table),
    problem: problem ? MAPPING_PROBLEM_TEXT[problem] : null,
  });

  const map = input.columnMap ?? (await findSavedColumnMap(input.tenantId, input.accountKey, table.headers));
  if (!map) return needsMapping(null);
  const mapProblems = checkColumnMap(map, table.headers);
  if (mapProblems.length > 0) return needsMapping(mapProblems[0]!, map);

  const refIdx = map.reference ? table.headers.indexOf(map.reference) : -1;
  const refs = refIdx >= 0 ? table.rows.map((r) => normalizeReference(r[refIdx])).filter((r): r is string => r !== null) : [];
  const known = await findKnownInboundReferences(input.tenantId, input.accountKey, refs);

  const outcome = await normalizeStatement({ table, map, accountKey: input.accountKey, knownInboundReferences: known });
  if (!outcome.ok) {
    if (outcome.problem === "too_many_rows") {
      return { status: "error", message: "This file has more than 5,000 rows. Download a shorter date range and upload that." };
    }
    return needsMapping(outcome.problem, map);
  }

  const saved = await saveStatementImport({
    tenantId: input.tenantId,
    userId: input.userId,
    actorLabel: input.actorLabel,
    accountKey: input.accountKey,
    fileName: file.name,
    fileSha256,
    columnMap: { headers: table.headers, map },
    result: outcome,
  });
  if (!saved.ok) return { status: "already_imported", importedAt: saved.importedAt?.toISOString() ?? null };
  let matching: Pick<MatchRunResult, "proposed" | "partial" | "review"> | null = null;
  try {
    const run = await runPaymentMatching(input.tenantId);
    matching = { proposed: run.proposed, partial: run.partial, review: run.review };
  } catch (error) {
    console.error("[gumapay] matching after import", error instanceof Error ? error.message.slice(0, 300) : error);
  }
  return { status: "imported", ...saved, matching };
}

// ─── 36b: matches ────────────────────────────────────────────────────────────

export type { PaymentReview };

/** What the To confirm tab shows. Runs the matcher first, so the list is current. */
export async function getPaymentReview(tenantId: string): Promise<PaymentReview> {
  try {
    await runPaymentMatching(tenantId);
  } catch (error) {
    console.error("[gumapay] matching before review", error instanceof Error ? error.message.slice(0, 300) : error);
  }
  return listPaymentReview(tenantId);
}

export const MAX_BULK_CONFIRM = 50;

export interface BulkConfirmResult {
  orderId: string;
  ok: boolean;
  orderNumber?: string;
  error?: string;
}

/**
 * "Confirm all": each order is confirmed on its own, through confirm_payment as the seller, each with
 * its own audit line. One failure doesn't stop the others.
 */
export async function confirmFoundPayments(input: {
  tenantId: string;
  actorId: string;
  actorLabel: string | null;
  orderIds: string[];
}): Promise<BulkConfirmResult[]> {
  const results: BulkConfirmResult[] = [];
  for (const orderId of [...new Set(input.orderIds)].slice(0, MAX_BULK_CONFIRM)) {
    const r = await confirmStatementPayment({ tenantId: input.tenantId, actorId: input.actorId, actorLabel: input.actorLabel, orderId });
    results.push(r.ok ? { orderId, ok: true, orderNumber: r.orderNumber } : { orderId, ok: false, error: r.error });
  }
  return results;
}

export type LineDecision = { action: "link"; orderId: string } | { action: "ignore" } | { action: "undo" };

export function decideStatementLine(input: { tenantId: string; actorId: string; actorLabel: string | null; lineId: string; decision: LineDecision }) {
  const actor = { tenantId: input.tenantId, actorId: input.actorId, actorLabel: input.actorLabel, lineId: input.lineId };
  switch (input.decision.action) {
    case "link":
      return linkStatementLine({ ...actor, orderId: input.decision.orderId });
    case "ignore":
      return ignoreStatementLine(actor);
    case "undo":
      return undoStatementLine(actor);
  }
}

// ─── 36c: COD remittances ────────────────────────────────────────────────────

/** Couriers a remittance report can come from: the parcel couriers plus the rider services. */
export const COD_REMITTANCE_COURIERS: Array<{ code: string; name: string }> = [
  { code: "jnt_ph", name: "J&T Express" },
  { code: "lbc", name: "LBC Express" },
  { code: "flash_ph", name: "Flash Express" },
  { code: "ninjavan_ph", name: "Ninja Van" },
  { code: "spx_ph", name: "SPX Express" },
  { code: "2go", name: "2GO" },
  { code: "gogo", name: "GoGo Xpress" },
  { code: "jrs", name: "JRS Express" },
  { code: "entrego", name: "Entrego" },
  { code: "xde", name: "XDE Logistics" },
  { code: "bayango", name: "BayanGo" },
  { code: "lalamove", name: "Lalamove" },
  { code: "grab", name: "Grab Express" },
  { code: "other", name: "Other courier" },
];
export const COD_COURIER_CODES = COD_REMITTANCE_COURIERS.map((c) => c.code) as [string, ...string[]];

export const remittanceMapSchema = z
  .object({
    waybill: header,
    codAmount: header.optional(),
    fees: header.optional(),
    net: header.optional(),
    date: header.optional(),
    reference: header.optional(),
    dateOrder: z.enum(["ymd", "mdy", "dmy"]).optional(),
    amountStyle: z.enum(["dot", "comma", "auto"]),
  })
  .strict();

export const REMITTANCE_PROBLEM_TEXT: Record<RemittanceMapProblem, string> = {
  missing_waybill: "Pick the waybill or tracking number column.",
  missing_cod_amount: "Pick the COD amount column (what the courier collected), or both the net and the fees columns.",
  missing_date_order: "Tell us how the dates are written (for example 12/18/2026 or 18/12/2026).",
  unknown_column: "One of the picked columns isn't in this file.",
};

export type ImportCodRemittanceResult =
  | { status: "needs_mapping"; headers: string[]; sample: string[][]; suggested: Partial<RemittanceColumnMap>; problem: string | null }
  | {
      status: "imported";
      importId: string;
      rowsRead: number;
      rowsSaved: number;
      rowsDuplicate: number;
      rowsSkipped: number;
      skipped: GumapaySkippedSummary[];
      reconcile: Pick<CodRunResult, "remitted" | "short" | "review">;
    }
  | { status: "already_imported"; importedAt: string | null }
  | { status: "error"; message: string };

/**
 * Imports one courier remittance report (CSV). Same steps as a statement: a mapping step for a new
 * layout, then the parcels are saved once each and matched to delivered COD orders. Orders don't change.
 */
export async function importCodRemittance(input: {
  tenantId: string;
  userId: string;
  actorLabel: string | null;
  courier: string;
  file: File;
  columnMap: RemittanceColumnMap | null;
}): Promise<ImportCodRemittanceResult> {
  const { file } = input;
  if (isSpreadsheet(file.name)) {
    return { status: "error", message: "Save the file as CSV first (in Excel or Sheets: File → Save as / Download → CSV), then upload that." };
  }
  if (file.size === 0) return { status: "error", message: "This file is empty." };
  if (file.size > MAX_STATEMENT_BYTES) return { status: "error", message: "This file is over 2 MB. Download a shorter date range and upload that." };
  if (!COD_COURIER_CODES.includes(input.courier)) return { status: "error", message: "Pick the courier this report is from." };

  const text = await file.text();
  if (text.includes("\u0000")) return { status: "error", message: "This doesn't look like a CSV file." };
  const fileSha256 = await sha256Hex(text);
  const existing = await findImportByFile(input.tenantId, fileSha256);
  if (existing) return { status: "already_imported", importedAt: existing.createdAt.toISOString() };

  const table = readStatement(text);
  if (!table || table.rows.length === 0) return { status: "error", message: "We couldn't find a table of parcels in this file." };

  const needsMapping = (problem: RemittanceMapProblem | null, current: Partial<RemittanceColumnMap> | null = input.columnMap): ImportCodRemittanceResult => ({
    status: "needs_mapping",
    headers: table.headers,
    sample: table.rows.slice(0, 5),
    suggested: current ?? suggestRemittanceMap(table),
    problem: problem ? REMITTANCE_PROBLEM_TEXT[problem] : null,
  });

  const map = input.columnMap ?? (await findSavedMap<RemittanceColumnMap>(input.tenantId, "cod_remittance", input.courier, table.headers));
  if (!map) return needsMapping(null);
  const problems = checkRemittanceMap(map, table.headers);
  if (problems.length > 0) return needsMapping(problems[0]!, map);

  const outcome = normalizeRemittance({ table, map });
  if (!outcome.ok) {
    if (outcome.problem === "too_many_rows") {
      return { status: "error", message: "This file has more than 5,000 parcels. Download a shorter date range and upload that." };
    }
    return needsMapping(outcome.problem, map);
  }

  const saved = await saveCodRemittanceImport({
    tenantId: input.tenantId,
    userId: input.userId,
    actorLabel: input.actorLabel,
    courier: input.courier,
    fileName: file.name,
    fileSha256,
    columnMap: { headers: table.headers, map },
    result: outcome,
  });
  if (!saved.ok) return { status: "already_imported", importedAt: null };
  const { reconcile, ok: _ok, ...rest } = saved;
  return { status: "imported", ...rest, reconcile: { remitted: reconcile.remitted, short: reconcile.short, review: reconcile.review } };
}

// ─── Phase 36d: reconciliation report ───────────────────────────────────────

export type ReconciliationQuery =
  | { ok: true; range: { from: Date; to: Date; label: string }; filter: ReconciliationFilter }
  | { ok: false; error: string };

/**
 * Reads the report's period (same presets as Reports), account (gcash | maya | bank) and branch from
 * query params or a JSON body. A branch id that isn't this shop's is refused, not ignored.
 */
export async function readReconciliationQuery(tenantId: string, params: URLSearchParams): Promise<ReconciliationQuery> {
  const range = parseReportRange(params);
  const rawAccount = params.get("account") ?? "";
  const account = rawAccount === "gcash" || rawAccount === "maya" || rawAccount === "bank" ? rawAccount : null;
  if (rawAccount && rawAccount !== "all" && !account) return { ok: false, error: "Unknown account." };
  const rawLocation = params.get("location") ?? "";
  let locationId: string | null = null;
  if (rawLocation && rawLocation !== "all") {
    if (!z.string().uuid().safeParse(rawLocation).success || !(await isShopBranch(tenantId, rawLocation))) {
      return { ok: false, error: "Unknown branch." };
    }
    locationId = rawLocation;
  }
  return { ok: true, range, filter: { account, locationId } };
}

/** CSV download headers: `payment-reconciliation-2026-12-01-to-2026-12-31.csv`. */
export function reconciliationCsvResponse(csv: string, period: { from: string; to: string }): Response {
  const day = (iso: string, endExclusive = false) => new Date(new Date(iso).getTime() + 8 * 3_600_000 - (endExclusive ? 1 : 0)).toISOString().slice(0, 10);
  return new Response(`\uFEFF${csv}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="payment-reconciliation-${day(period.from)}-to-${day(period.to, true)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
