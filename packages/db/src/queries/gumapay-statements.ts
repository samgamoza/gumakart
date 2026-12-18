import { and, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import {
  centavosToDecimal,
  receivingAccountsFrom,
  type ColumnMap,
  type NormalizeResult,
  type ReceivingAccount,
  type SkippedRow,
} from "@gumakart/gumapay";
import { getDb } from "../client";
import { gumapayStatementImports, gumapayTransactions, tenants, type GumapayImportKind, type GumapaySkippedSummary } from "../schema/index";
import { recordAuditEvent } from "./audit";
import { resolveTenantPaymentsSettings } from "./manual-payments";

/**
 * Phase 36a (docs/PHASE-36-GUMAPAY-SPEC.md): GumaKart's adapter for the GumaPay engine — the shop's
 * receiving accounts, saved column maps, and saving imported statement lines.
 * Nothing in this file changes an order or a payment.
 */

/** The shop's filled-in GCash / Maya / bank accounts (GumaPay `ReceivingAccountSource`). */
export async function listGumapayReceivingAccounts(tenantId: string): Promise<ReceivingAccount[]> {
  const [tenant] = await getDb()
    .select({ settingsJson: tenants.settingsJson })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!tenant) return [];
  const payments = resolveTenantPaymentsSettings(tenant.settingsJson as Record<string, unknown> | null);
  return receivingAccountsFrom(payments.receiving);
}

/** Stored on the import so the next file with the same headers maps itself. */
export interface StoredColumnMap {
  headers: string[];
  map: ColumnMap;
}

function sameHeaders(a: unknown, b: string[]): boolean {
  return Array.isArray(a) && a.length === b.length && a.every((h, i) => h === b[i]);
}

/** The map the seller confirmed last time for this account and these exact headers, if any. */
export async function findSavedColumnMap(tenantId: string, accountKey: string, headers: string[]): Promise<ColumnMap | null> {
  return findSavedMap<ColumnMap>(tenantId, "statement", accountKey, headers);
}

/** 36c reuses this for courier remittance maps (kind cod_remittance, account_key = courier). */
export async function findSavedMap<T>(tenantId: string, kind: GumapayImportKind, accountKey: string, headers: string[]): Promise<T | null> {
  const recent = await getDb()
    .select({ columnMap: gumapayStatementImports.columnMap })
    .from(gumapayStatementImports)
    .where(
      and(
        eq(gumapayStatementImports.tenantId, tenantId),
        eq(gumapayStatementImports.kind, kind),
        eq(gumapayStatementImports.accountKey, accountKey),
        isNotNull(gumapayStatementImports.columnMap)
      )
    )
    .orderBy(desc(gumapayStatementImports.createdAt))
    .limit(10);
  for (const row of recent) {
    const stored = row.columnMap as { headers?: unknown; map?: T } | null;
    if (stored?.map && sameHeaders(stored.headers, headers)) return stored.map;
  }
  return null;
}

/** References of incoming lines already saved for this account, among `refs` (for reversal spotting). */
export async function findKnownInboundReferences(tenantId: string, accountKey: string, refs: string[]): Promise<Set<string>> {
  const unique = [...new Set(refs)].slice(0, 5000);
  if (unique.length === 0) return new Set();
  const rows = await getDb()
    .select({ ref: gumapayTransactions.providerReference })
    .from(gumapayTransactions)
    .where(
      and(
        eq(gumapayTransactions.tenantId, tenantId),
        eq(gumapayTransactions.accountKey, accountKey),
        eq(gumapayTransactions.direction, "in"),
        inArray(gumapayTransactions.providerReference, unique)
      )
    );
  return new Set(rows.map((r) => r.ref).filter((r): r is string => r !== null));
}

/** Import with this exact file, if one is live (same file can't be imported twice). */
export async function findImportByFile(tenantId: string, fileSha256: string): Promise<{ id: string; createdAt: Date } | null> {
  const [row] = await getDb()
    .select({ id: gumapayStatementImports.id, createdAt: gumapayStatementImports.createdAt })
    .from(gumapayStatementImports)
    .where(
      and(
        eq(gumapayStatementImports.tenantId, tenantId),
        eq(gumapayStatementImports.fileSha256, fileSha256),
        eq(gumapayStatementImports.status, "done")
      )
    )
    .limit(1);
  return row ?? null;
}

export function summarizeSkipped(skipped: SkippedRow[]): GumapaySkippedSummary[] {
  const byReason = new Map<string, GumapaySkippedSummary>();
  for (const s of skipped) {
    const entry = byReason.get(s.reason) ?? { reason: s.reason, count: 0, rows: [] };
    entry.count++;
    if (entry.rows.length < 10) entry.rows.push(s.row);
    byReason.set(s.reason, entry);
  }
  return [...byReason.values()];
}

export interface SaveStatementImportInput {
  tenantId: string;
  userId: string | null;
  actorLabel?: string | null;
  accountKey: string;
  fileName: string;
  fileSha256: string;
  columnMap: StoredColumnMap;
  result: NormalizeResult;
}

export type SaveStatementImportOutcome =
  | {
      ok: true;
      importId: string;
      rowsRead: number;
      rowsSaved: number;
      rowsDuplicate: number;
      rowsSkipped: number;
      outgoingDropped: number;
      skipped: GumapaySkippedSummary[];
    }
  | { ok: false; reason: "already_imported"; importedAt: Date | null };

const INSERT_CHUNK = 500;

/**
 * Saves one statement in one transaction: the import row, then its lines. A line already saved (same
 * provider reference, or same content hash) is skipped by the unique indexes and counted as a duplicate,
 * so overlapping files and retries never save a line twice.
 */
export async function saveStatementImport(input: SaveStatementImportInput): Promise<SaveStatementImportOutcome> {
  const { result } = input;
  const skipped = summarizeSkipped(result.skipped);

  const saved = await getDb().transaction(async (tx) => {
    const [created] = await tx
      .insert(gumapayStatementImports)
      .values({
        tenantId: input.tenantId,
        accountKey: input.accountKey,
        source: "csv",
        fileName: input.fileName.slice(0, 255),
        fileSha256: input.fileSha256,
        columnMap: input.columnMap as unknown as Record<string, unknown>,
        periodStart: result.periodStart,
        periodEnd: result.periodEnd,
        rowsRead: result.rowsRead,
        rowsSkipped: result.skipped.length,
        outgoingDropped: result.outgoingDropped,
        skippedReasons: skipped,
        createdBy: input.userId,
      })
      .onConflictDoNothing()
      .returning({ id: gumapayStatementImports.id });
    if (!created) return null; // the same file was imported a moment ago (double tap)

    let rowsSaved = 0;
    for (let i = 0; i < result.lines.length; i += INSERT_CHUNK) {
      const chunk = result.lines.slice(i, i + INSERT_CHUNK);
      const inserted = await tx
        .insert(gumapayTransactions)
        .values(
          chunk.map((line) => ({
            tenantId: input.tenantId,
            importId: created.id,
            accountKey: input.accountKey,
            direction: line.direction,
            amount: centavosToDecimal(line.amountCentavos),
            occurredAt: line.occurredAt,
            providerReference: line.providerReference,
            memo: line.memo,
            counterpartyName: line.counterpartyName,
            counterpartyLast4: line.counterpartyLast4,
            lineHash: line.lineHash,
          }))
        )
        .onConflictDoNothing()
        .returning({ id: gumapayTransactions.id });
      rowsSaved += inserted.length;
    }
    const rowsDuplicate = result.lines.length - rowsSaved;

    await tx
      .update(gumapayStatementImports)
      .set({ rowsSaved, rowsDuplicate })
      .where(and(eq(gumapayStatementImports.id, created.id), eq(gumapayStatementImports.tenantId, input.tenantId)));

    return { importId: created.id, rowsSaved, rowsDuplicate };
  });

  if (!saved) {
    const existing = await findImportByFile(input.tenantId, input.fileSha256);
    return { ok: false, reason: "already_imported", importedAt: existing?.createdAt ?? null };
  }

  await recordAuditEvent({
    tenantId: input.tenantId,
    actorId: input.userId,
    actorLabel: input.actorLabel ?? null,
    action: "gumapay.statement_imported",
    entityType: "gumapay_statement_import",
    entityId: saved.importId,
    details: {
      accountKey: input.accountKey,
      rowsRead: result.rowsRead,
      rowsSaved: saved.rowsSaved,
      rowsDuplicate: saved.rowsDuplicate,
      rowsSkipped: result.skipped.length,
      outgoingDropped: result.outgoingDropped,
    },
  });

  return {
    ok: true,
    importId: saved.importId,
    rowsRead: result.rowsRead,
    rowsSaved: saved.rowsSaved,
    rowsDuplicate: saved.rowsDuplicate,
    rowsSkipped: result.skipped.length,
    outgoingDropped: result.outgoingDropped,
    skipped,
  };
}

export interface StatementImportRow {
  id: string;
  accountKey: string;
  fileName: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  rowsRead: number;
  rowsSaved: number;
  rowsDuplicate: number;
  rowsSkipped: number;
  outgoingDropped: number;
  skippedReasons: GumapaySkippedSummary[];
  createdAt: Date;
}

export async function listStatementImports(tenantId: string, limit = 20): Promise<StatementImportRow[]> {
  return getDb()
    .select({
      id: gumapayStatementImports.id,
      accountKey: gumapayStatementImports.accountKey,
      fileName: gumapayStatementImports.fileName,
      periodStart: gumapayStatementImports.periodStart,
      periodEnd: gumapayStatementImports.periodEnd,
      rowsRead: gumapayStatementImports.rowsRead,
      rowsSaved: gumapayStatementImports.rowsSaved,
      rowsDuplicate: gumapayStatementImports.rowsDuplicate,
      rowsSkipped: gumapayStatementImports.rowsSkipped,
      outgoingDropped: gumapayStatementImports.outgoingDropped,
      skippedReasons: gumapayStatementImports.skippedReasons,
      createdAt: gumapayStatementImports.createdAt,
    })
    .from(gumapayStatementImports)
    .where(and(eq(gumapayStatementImports.tenantId, tenantId), eq(gumapayStatementImports.status, "done"), eq(gumapayStatementImports.kind, "statement")))
    .orderBy(desc(gumapayStatementImports.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
}

export type DeleteStatementImportOutcome = { ok: true; linesDeleted: number } | { ok: false; reason: "not_found" | "has_matches" };

/**
 * Deletes an import's lines and marks the import deleted (the row stays, for the history). Refused when
 * any of its lines is confirmed on an order or was reversed after (36b); open proposals go with the lines.
 */
export async function deleteStatementImport(params: { tenantId: string; importId: string; userId: string | null; actorLabel?: string | null }): Promise<DeleteStatementImportOutcome> {
  const outcome = await getDb().transaction(async (tx): Promise<DeleteStatementImportOutcome> => {
    const [row] = await tx
      .select({ id: gumapayStatementImports.id })
      .from(gumapayStatementImports)
      .where(
        and(
          eq(gumapayStatementImports.id, params.importId),
          eq(gumapayStatementImports.tenantId, params.tenantId),
          eq(gumapayStatementImports.status, "done"),
          eq(gumapayStatementImports.kind, "statement")
        )
      )
      .for("update")
      .limit(1);
    if (!row) return { ok: false, reason: "not_found" };

    const [inUse] = await tx
      .select({ id: gumapayTransactions.id })
      .from(gumapayTransactions)
      .where(
        and(
          eq(gumapayTransactions.importId, row.id),
          eq(gumapayTransactions.tenantId, params.tenantId),
          inArray(gumapayTransactions.status, ["matched", "reversed"])
        )
      )
      .limit(1);
    if (inUse) return { ok: false, reason: "has_matches" };

    const deleted = await tx
      .delete(gumapayTransactions)
      .where(and(eq(gumapayTransactions.importId, row.id), eq(gumapayTransactions.tenantId, params.tenantId)))
      .returning({ id: gumapayTransactions.id });
    await tx
      .update(gumapayStatementImports)
      .set({ status: "deleted", deletedAt: new Date() })
      .where(and(eq(gumapayStatementImports.id, row.id), eq(gumapayStatementImports.tenantId, params.tenantId)));
    return { ok: true, linesDeleted: deleted.length };
  });

  if (outcome.ok) {
    await recordAuditEvent({
      tenantId: params.tenantId,
      actorId: params.userId,
      actorLabel: params.actorLabel ?? null,
      action: "gumapay.statement_deleted",
      entityType: "gumapay_statement_import",
      entityId: params.importId,
      details: { linesDeleted: outcome.linesDeleted },
    });
  }
  return outcome;
}

/** Retention: counterparty names on statement lines go after 180 days; amounts and references stay. */
export async function clearOldStatementNames(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - 180 * 86_400_000);
  const db = getDb();
  // tenant-scope: system — retention sweep across all shops, touches only the name column.
  const cleared = await db.update(gumapayTransactions)
    .set({ counterpartyName: null })
    .where(and(lt(gumapayTransactions.createdAt, cutoff), isNotNull(gumapayTransactions.counterpartyName)))
    .returning({ id: gumapayTransactions.id });
  return cleared.length;
}

/** Number of saved statement lines for a shop, for tests and ops checks. */
export async function countGumapayLines(tenantId: string): Promise<number> {
  const [row] = await getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(gumapayTransactions)
    .where(eq(gumapayTransactions.tenantId, tenantId));
  return row?.n ?? 0;
}
