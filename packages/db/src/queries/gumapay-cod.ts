import { and, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import {
  centavosToDecimal,
  codDueBy,
  codShortCentavos,
  codWindowDays,
  decimalToCentavos,
  normalizeCodWaybill,
  orderNumberPrefix,
  reconcileCod,
  type CodExpectationFacts,
  type CodLineFacts,
  type RemittanceColumnMap,
  type RemittanceLine,
  type RemittanceSkipReason,
} from "@gumakart/gumapay";
import { getDb } from "../client";
import {
  gumapayCodExpectations,
  gumapayCodRemittanceLines,
  gumapayStatementImports,
  orders,
  type GumapayCodLineStatus,
  type GumapayCodSource,
  type GumapayCodStatus,
  type GumapaySkippedSummary,
} from "../schema/index";
import { courierFromLabel } from "../types/couriers";
import { recordAuditEvent } from "./audit";
import { emitGumapayEvents, type GumapayEventInput } from "./gumapay-events";

/**
 * Phase 36c (docs/PHASE-36-GUMAPAY-SPEC.md): COD remittance reconciliation for GumaKart.
 *
 * A delivered COD order is already `paid`. This file tracks whether the courier passed the cash on:
 * one `cod_expectations` row per delivered COD parcel, matched against the parcel lines of the
 * courier remittance reports the seller uploads.
 *
 * It only writes GumaPay's own tables. It never changes an order, a payment row or a wallet, and it
 * never calls an order action (decision D3: delivered COD stays paid). A guard test checks this.
 */

type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Delivered COD orders older than this when 36c first sees them get no expectation (no flood of old "overdue"). */
export const COD_LOOKBACK_DAYS = 30;
/** Parcels and lines older than this are no longer reconciled (they stay in reports). */
const RECONCILE_DAYS = 180;

async function lockShopCod(tx: Tx, tenantId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('gumapay-cod'), hashtext(${tenantId}))`);
}

/** Courier codes a remittance file can be for: GumaKart's parcel couriers plus the rider services. */
export const COD_RIDER_SERVICES = ["bayango", "lalamove", "grab"] as const;

interface ParcelInfo {
  courier: string | null;
  waybill: string | null;
}

/** Which courier carried a parcel and its waybill, from the order's shipment or rider booking. */
export function parcelInfoOf(r: {
  shipment_courier: unknown;
  shipment_waybill: unknown;
  delivery_provider: unknown;
  delivery_courier: unknown;
  delivery_waybill: unknown;
  delivery_booking: unknown;
}): ParcelInfo {
  if (r.shipment_courier) {
    return { courier: String(r.shipment_courier).slice(0, 24), waybill: normalizeCodWaybill(r.shipment_waybill as string | null) };
  }
  const provider = r.delivery_provider ? String(r.delivery_provider) : null;
  if (provider && provider !== "manual") {
    return { courier: provider, waybill: normalizeCodWaybill((r.delivery_waybill ?? r.delivery_booking) as string | null) };
  }
  if (provider === "manual") {
    const courier = courierFromLabel(r.delivery_courier as string | null)?.code ?? null;
    return { courier, waybill: normalizeCodWaybill(r.delivery_waybill as string | null) };
  }
  return { courier: null, waybill: null };
}

/** COD cash the buyer hands over: the total less any gift card part. */
function codDueCentavos(total: unknown, giftCard: unknown): number {
  const due = decimalToCentavos(String(total ?? "0")) - decimalToCentavos(String(giftCard ?? "0"));
  return Math.max(due, 0);
}

/**
 * New delivered COD parcels → expectations. COD orders delivered by a courier or rider only: pickup,
 * POS and marketplace orders are left out (the seller or the marketplace has that cash).
 */
async function createMissingExpectations(tx: Tx, tenantId: string, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - COD_LOOKBACK_DAYS * 86_400_000).toISOString();
  const rows = (await tx.execute(sql`
    select * from (
      select o.id, o.total, o.gift_card_amount,
        coalesce(
          (select max(p.paid_at) from payment_transactions p where p.order_id = o.id and p.gateway::text = 'cod' and p.status::text = 'paid'),
          (select max(d2.delivered_at) from deliveries d2 where d2.order_id = o.id),
          (select max(s2.status_at) from shipments s2 where s2.order_id = o.id and s2.tenant_id = o.tenant_id and s2.delivery_status = 'delivered'),
          o.completed_at
        ) as delivered_at,
        s.courier_code as shipment_courier, s.tracking_number as shipment_waybill,
        d.provider as delivery_provider, d.courier_name as delivery_courier,
        d.tracking_number as delivery_waybill, d.provider_order_id as delivery_booking
      from orders o
      left join lateral (
        select courier_code, tracking_number from shipments s
        where s.order_id = o.id and s.tenant_id = o.tenant_id and s.replaced_at is null
        order by s.created_at desc limit 1
      ) s on true
      left join lateral (
        select provider::text as provider, courier_name, tracking_number, provider_order_id from deliveries d
        where d.order_id = o.id and coalesce(d.status, '') not ilike 'cancel%'
        order by d.booked_at desc nulls last limit 1
      ) d on true
      where o.tenant_id = ${tenantId}
        and o.payment_method = 'cod'
        and coalesce(o.delivery_type, 'delivery') = 'delivery'
        and o.external_order_id is null
        and o.register_session_id is null
        and coalesce(o.sales_channel, '') <> 'pos'
        and o.fulfillment_state::text = 'delivered'
        and not exists (select 1 from gumapay.cod_expectations e where e.order_id = o.id)
    ) c
    where c.delivered_at is null or c.delivered_at >= ${cutoff}::timestamptz
    limit 500
  `)) as unknown as Array<Record<string, unknown>>;
  if (rows.length === 0) return 0;

  const values = rows.map((r) => {
    const info = parcelInfoOf(r as Parameters<typeof parcelInfoOf>[0]);
    const deliveredAt = r.delivered_at ? new Date(String(r.delivered_at)) : now;
    return {
      orderId: String(r.id),
      tenantId,
      courier: info.courier,
      waybill: info.waybill,
      expectedAmount: centavosToDecimal(codDueCentavos(r.total, r.gift_card_amount)),
      deliveredAt,
      dueBy: codDueBy(deliveredAt, codWindowDays(info.courier)),
    };
  });
  const inserted = await tx.insert(gumapayCodExpectations).values(values).onConflictDoNothing().returning({ id: gumapayCodExpectations.orderId });
  return inserted.length;
}

export interface CodRunResult {
  created: number;
  becameOverdue: number;
  remitted: number;
  short: number;
  review: number;
  changed: boolean;
}

/**
 * Reconciles one shop: makes expectations for newly delivered COD parcels, matches remittance lines,
 * and moves parcels past their window to overdue (once). Writes only what changed.
 */
export async function runCodReconciliation(tenantId: string, now = new Date()): Promise<CodRunResult> {
  return getDb().transaction(async (tx) => {
    await lockShopCod(tx, tenantId);
    return reconcileShopInTx(tx, tenantId, now);
  });
}

async function reconcileShopInTx(tx: Tx, tenantId: string, now: Date): Promise<CodRunResult> {
  const created = await createMissingExpectations(tx, tenantId, now);
  const since = new Date(now.getTime() - RECONCILE_DAYS * 86_400_000);

  const expRows = await tx
    .select({
      e: gumapayCodExpectations,
      orderNumber: orders.orderNumber,
      orderState: orders.orderState,
      paymentState: orders.paymentState,
      fulfillmentState: orders.fulfillmentState,
    })
    .from(gumapayCodExpectations)
    .innerJoin(orders, eq(orders.id, gumapayCodExpectations.orderId))
    .where(
      and(
        eq(gumapayCodExpectations.tenantId, tenantId),
        or(inArray(gumapayCodExpectations.status, ["expected", "overdue", "short"]), gte(gumapayCodExpectations.deliveredAt, since))
      )
    );
  const loaded = new Set(expRows.map((r) => r.e.orderId));
  const linkedLineIds = expRows.map((r) => r.e.remittanceLineId).filter((id): id is string => id !== null);

  const lineRows = await tx
    .select()
    .from(gumapayCodRemittanceLines)
    .where(
      and(
        eq(gumapayCodRemittanceLines.tenantId, tenantId),
        or(
          inArray(gumapayCodRemittanceLines.status, ["unknown", "not_due"]),
          gte(gumapayCodRemittanceLines.createdAt, since),
          ...(linkedLineIds.length ? [inArray(gumapayCodRemittanceLines.id, linkedLineIds)] : [])
        )
      )
    );
  // A line already tied to a parcel we didn't load stays as it is.
  const lines = lineRows.filter((l) => l.orderId === null || loaded.has(l.orderId));

  const facts: CodExpectationFacts[] = expRows.map(({ e, orderNumber, orderState, paymentState, fulfillmentState }) => ({
    orderId: e.orderId,
    orderNumber,
    waybill: e.waybill,
    expectedCentavos: decimalToCentavos(e.expectedAmount),
    dueBy: e.dueBy,
    delivery: fulfillmentState === "delivered" && orderState !== "cancelled" && paymentState !== "refunded" ? "delivered" : "not_delivered",
    status: e.status,
    source: e.source,
    sellerReceived: e.sellerReceivedAt !== null,
  }));
  const lineFacts: CodLineFacts[] = lines.map((l) => ({
    id: l.id,
    waybill: l.waybill,
    reference: l.reference,
    collectedCentavos: decimalToCentavos(l.collectedAmount),
    feesCentavos: decimalToCentavos(l.feesAmount),
    status: l.status,
    createdAt: l.createdAt,
  }));
  const prefixes = new Set<string>();
  for (const f of facts) {
    const p = orderNumberPrefix(f.orderNumber);
    if (p) prefixes.add(p);
  }

  const plan = reconcileCod({ expectations: facts, lines: lineFacts, orderPrefixes: prefixes, now });

  let changed = created > 0;
  let becameOverdue = 0;
  const byId = new Map(expRows.map((r) => [r.e.orderId, r.e]));
  const orderNumberById = new Map(expRows.map((r) => [r.e.orderId, r.orderNumber]));
  const codEvents: GumapayEventInput[] = [];
  for (const out of plan.expectations) {
    const cur = byId.get(out.orderId)!;
    const remitted = out.remittedCentavos === null ? null : centavosToDecimal(out.remittedCentavos);
    const fees = out.feesCentavos === null ? null : centavosToDecimal(out.feesCentavos);
    const same =
      cur.status === out.status &&
      (cur.remittedAmount === null ? null : centavosToDecimal(decimalToCentavos(cur.remittedAmount))) === remitted &&
      (cur.feesAmount === null ? null : centavosToDecimal(decimalToCentavos(cur.feesAmount))) === fees &&
      cur.remittanceLineId === out.remittanceLineId &&
      cur.source === out.source;
    if (same) continue;
    if (out.becameOverdue) becameOverdue++;
    if (out.becameOverdue || (out.status === "short" && cur.status !== "short")) {
      codEvents.push({
        event: out.becameOverdue ? "cod.remittance_overdue" : "cod.remittance_short",
        entityType: "cod_parcel",
        entityId: out.orderId,
        object: {
          order: { id: out.orderId, order_number: orderNumberById.get(out.orderId) ?? null },
          courier: cur.courier,
          waybill: cur.waybill,
          expected_amount: centavosToDecimal(decimalToCentavos(cur.expectedAmount)),
          remitted_amount: remitted,
          fees: fees,
          delivered_at: cur.deliveredAt.toISOString(),
          due_by: cur.dueBy.toISOString(),
          status: out.status,
          // GumaPay never changes the order: delivered COD stays paid (decision D3).
          order_changed: false,
        },
      });
    }
    changed = true;
    await tx
      .update(gumapayCodExpectations)
      .set({
        status: out.status,
        remittedAmount: remitted,
        feesAmount: fees,
        remittanceLineId: out.remittanceLineId,
        source: out.source,
        ...(out.becameOverdue ? { overdueAt: sql`coalesce(${gumapayCodExpectations.overdueAt}, ${now.toISOString()}::timestamptz)` } : {}),
        updatedAt: now,
      })
      .where(and(eq(gumapayCodExpectations.orderId, out.orderId), eq(gumapayCodExpectations.tenantId, tenantId)));
  }

  const lineById = new Map(lines.map((l) => [l.id, l]));
  for (const out of plan.lines) {
    const cur = lineById.get(out.lineId)!;
    if (cur.status === out.status && cur.orderId === out.orderId) continue;
    changed = true;
    await tx
      .update(gumapayCodRemittanceLines)
      .set({ status: out.status, orderId: out.orderId })
      .where(and(eq(gumapayCodRemittanceLines.id, out.lineId), eq(gumapayCodRemittanceLines.tenantId, tenantId)));
  }

  await emitGumapayEvents(tx, tenantId, codEvents);

  const count = (s: GumapayCodStatus) => plan.expectations.filter((e) => e.status === s).length;
  const result: CodRunResult = {
    created,
    becameOverdue,
    remitted: count("remitted"),
    short: count("short"),
    review: plan.lines.filter((l) => l.status === "unknown" || l.status === "not_due").length,
    changed,
  };
  if (changed) {
    await recordAuditEvent(
      {
        tenantId,
        actorId: null,
        actorLabel: "GumaPay",
        action: "gumapay.cod_reconciled",
        entityType: "gumapay_cod",
        entityId: null,
        details: { created: result.created, becameOverdue, remitted: result.remitted, short: result.short, review: result.review },
      },
      tx
    );
  }
  return result;
}

/** Every shop with COD work: delivered COD in the lookback window, open parcels, or lines to review. */
export async function runCodReconciliationForAllShops(now = new Date()): Promise<{ shops: number; created: number; becameOverdue: number; failed: number }> {
  const since = new Date(now.getTime() - (COD_LOOKBACK_DAYS + 30) * 86_400_000).toISOString();
  // tenant-scope: system — cron over every shop; each shop is then reconciled on its own.
  const rows = (await getDb().execute(sql`
    select distinct tenant_id from orders
      where payment_method = 'cod' and fulfillment_state::text = 'delivered' and created_at > ${since}::timestamptz
    union
    select distinct tenant_id from gumapay.cod_expectations where status in ('expected', 'overdue', 'short')
    union
    select distinct tenant_id from gumapay.cod_remittance_lines where status = 'unknown'
  `)) as unknown as Array<{ tenant_id: string }>;
  let created = 0;
  let becameOverdue = 0;
  let failed = 0;
  for (const r of rows) {
    try {
      const out = await runCodReconciliation(String(r.tenant_id), now);
      created += out.created;
      becameOverdue += out.becameOverdue;
    } catch (error) {
      failed++;
      console.error("[gumapay cod] shop failed", error instanceof Error ? error.message.slice(0, 300) : error);
    }
  }
  return { shops: rows.length, created, becameOverdue, failed };
}

// ─── Uploading a remittance report ──────────────────────────────────────────

export interface StoredRemittanceMap {
  headers: string[];
  map: RemittanceColumnMap;
}

function summarize(skipped: Array<{ row: number; reason: RemittanceSkipReason }>): GumapaySkippedSummary[] {
  const by = new Map<string, GumapaySkippedSummary>();
  for (const s of skipped) {
    const entry = by.get(s.reason) ?? { reason: s.reason, count: 0, rows: [] };
    entry.count++;
    if (entry.rows.length < 10) entry.rows.push(s.row);
    by.set(s.reason, entry);
  }
  return [...by.values()];
}

export type SaveCodRemittanceOutcome =
  | {
      ok: true;
      importId: string;
      rowsRead: number;
      rowsSaved: number;
      rowsDuplicate: number;
      rowsSkipped: number;
      skipped: GumapaySkippedSummary[];
      reconcile: CodRunResult;
    }
  | { ok: false; reason: "already_imported" };

const INSERT_CHUNK = 500;

/**
 * Saves one remittance report and reconciles the shop, in one transaction. A parcel already saved for
 * this courier (same waybill, any earlier file) is skipped and counted as a duplicate, so re-uploading
 * a file, or an overlapping one, changes nothing.
 */
export async function saveCodRemittanceImport(input: {
  tenantId: string;
  userId: string | null;
  actorLabel?: string | null;
  courier: string;
  fileName: string;
  fileSha256: string;
  columnMap: StoredRemittanceMap;
  result: { lines: RemittanceLine[]; rowsRead: number; skipped: Array<{ row: number; reason: RemittanceSkipReason }>; periodStart: Date | null; periodEnd: Date | null };
  now?: Date;
}): Promise<SaveCodRemittanceOutcome> {
  const now = input.now ?? new Date();
  const skipped = summarize(input.result.skipped);
  const saved = await getDb().transaction(async (tx) => {
    await lockShopCod(tx, input.tenantId);
    const [created] = await tx
      .insert(gumapayStatementImports)
      .values({
        tenantId: input.tenantId,
        kind: "cod_remittance",
        accountKey: input.courier,
        source: "csv",
        fileName: input.fileName.slice(0, 255),
        fileSha256: input.fileSha256,
        columnMap: input.columnMap as unknown as Record<string, unknown>,
        periodStart: input.result.periodStart,
        periodEnd: input.result.periodEnd,
        rowsRead: input.result.rowsRead,
        rowsSkipped: input.result.skipped.length,
        skippedReasons: skipped,
        createdBy: input.userId,
      })
      .onConflictDoNothing()
      .returning({ id: gumapayStatementImports.id });
    if (!created) return null;

    let rowsSaved = 0;
    for (let i = 0; i < input.result.lines.length; i += INSERT_CHUNK) {
      const chunk = input.result.lines.slice(i, i + INSERT_CHUNK);
      const inserted = await tx
        .insert(gumapayCodRemittanceLines)
        .values(
          chunk.map((l) => ({
            tenantId: input.tenantId,
            importId: created.id,
            courier: input.courier,
            waybill: l.waybill,
            collectedAmount: centavosToDecimal(l.collectedCentavos),
            feesAmount: centavosToDecimal(l.feesCentavos),
            netAmount: centavosToDecimal(l.netCentavos),
            remittedAt: l.remittedAt,
            reference: l.reference,
            rowNumber: l.row,
            createdAt: now,
          }))
        )
        .onConflictDoNothing()
        .returning({ id: gumapayCodRemittanceLines.id });
      rowsSaved += inserted.length;
    }
    const rowsDuplicate = input.result.lines.length - rowsSaved;
    await tx
      .update(gumapayStatementImports)
      .set({ rowsSaved, rowsDuplicate })
      .where(and(eq(gumapayStatementImports.id, created.id), eq(gumapayStatementImports.tenantId, input.tenantId)));
    const reconcile = await reconcileShopInTx(tx, input.tenantId, now);
    return { importId: created.id, rowsSaved, rowsDuplicate, reconcile };
  });
  if (!saved) return { ok: false, reason: "already_imported" };

  await recordAuditEvent({
    tenantId: input.tenantId,
    actorId: input.userId,
    actorLabel: input.actorLabel ?? null,
    action: "gumapay.cod_remittance_imported",
    entityType: "gumapay_statement_import",
    entityId: saved.importId,
    details: { courier: input.courier, rowsRead: input.result.rowsRead, rowsSaved: saved.rowsSaved, rowsDuplicate: saved.rowsDuplicate, rowsSkipped: input.result.skipped.length },
  });
  return {
    ok: true,
    importId: saved.importId,
    rowsRead: input.result.rowsRead,
    rowsSaved: saved.rowsSaved,
    rowsDuplicate: saved.rowsDuplicate,
    rowsSkipped: input.result.skipped.length,
    skipped,
    reconcile: saved.reconcile,
  };
}

export interface CodRemittanceImportRow {
  id: string;
  courier: string;
  fileName: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  rowsRead: number;
  rowsSaved: number;
  rowsDuplicate: number;
  rowsSkipped: number;
  skippedReasons: GumapaySkippedSummary[];
  createdAt: Date;
}

export async function listCodRemittanceImports(tenantId: string, limit = 20): Promise<CodRemittanceImportRow[]> {
  return getDb()
    .select({
      id: gumapayStatementImports.id,
      courier: gumapayStatementImports.accountKey,
      fileName: gumapayStatementImports.fileName,
      periodStart: gumapayStatementImports.periodStart,
      periodEnd: gumapayStatementImports.periodEnd,
      rowsRead: gumapayStatementImports.rowsRead,
      rowsSaved: gumapayStatementImports.rowsSaved,
      rowsDuplicate: gumapayStatementImports.rowsDuplicate,
      rowsSkipped: gumapayStatementImports.rowsSkipped,
      skippedReasons: gumapayStatementImports.skippedReasons,
      createdAt: gumapayStatementImports.createdAt,
    })
    .from(gumapayStatementImports)
    .where(and(eq(gumapayStatementImports.tenantId, tenantId), eq(gumapayStatementImports.status, "done"), eq(gumapayStatementImports.kind, "cod_remittance")))
    .orderBy(desc(gumapayStatementImports.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
}

/**
 * Deletes a remittance report's lines (the import row stays, marked deleted) and reconciles again, so
 * the parcels it covered go back to expected or overdue. Nothing about any order changes.
 */
export async function deleteCodRemittanceImport(params: { tenantId: string; importId: string; userId: string | null; actorLabel?: string | null; now?: Date }): Promise<{ ok: true; linesDeleted: number } | { ok: false; reason: "not_found" }> {
  const now = params.now ?? new Date();
  const outcome = await getDb().transaction(async (tx) => {
    await lockShopCod(tx, params.tenantId);
    const [row] = await tx
      .select({ id: gumapayStatementImports.id })
      .from(gumapayStatementImports)
      .where(
        and(
          eq(gumapayStatementImports.id, params.importId),
          eq(gumapayStatementImports.tenantId, params.tenantId),
          eq(gumapayStatementImports.status, "done"),
          eq(gumapayStatementImports.kind, "cod_remittance")
        )
      )
      .for("update")
      .limit(1);
    if (!row) return null;
    const deleted = await tx
      .delete(gumapayCodRemittanceLines)
      .where(and(eq(gumapayCodRemittanceLines.importId, row.id), eq(gumapayCodRemittanceLines.tenantId, params.tenantId)))
      .returning({ id: gumapayCodRemittanceLines.id });
    await tx
      .update(gumapayStatementImports)
      .set({ status: "deleted", deletedAt: now })
      .where(and(eq(gumapayStatementImports.id, row.id), eq(gumapayStatementImports.tenantId, params.tenantId)));
    await reconcileShopInTx(tx, params.tenantId, now);
    return deleted.length;
  });
  if (outcome === null) return { ok: false, reason: "not_found" };
  await recordAuditEvent({
    tenantId: params.tenantId,
    actorId: params.userId,
    actorLabel: params.actorLabel ?? null,
    action: "gumapay.cod_remittance_deleted",
    entityType: "gumapay_statement_import",
    entityId: params.importId,
    details: { linesDeleted: outcome },
  });
  return { ok: true, linesDeleted: outcome };
}

// ─── Seller decisions ───────────────────────────────────────────────────────

export type CodCashOutcome = { ok: true; status: GumapayCodStatus } | { ok: false; error: string };

/**
 * "Cash received" on a delivered COD order (own rider, walk-in): the parcel counts as remitted, with
 * source = seller and an audit line. `received: false` takes the tick back. Never changes the order.
 */
export async function setCodCashReceived(params: { tenantId: string; orderId: string; actorId: string | null; actorLabel?: string | null; received: boolean; now?: Date }): Promise<CodCashOutcome> {
  const now = params.now ?? new Date();
  const outcome = await getDb().transaction(async (tx): Promise<CodCashOutcome> => {
    await lockShopCod(tx, params.tenantId);
    const [order] = await tx
      .select({ id: orders.id, paymentMethod: orders.paymentMethod, fulfillmentState: orders.fulfillmentState, total: orders.total, giftCardAmount: orders.giftCardAmount })
      .from(orders)
      .where(and(eq(orders.id, params.orderId), eq(orders.tenantId, params.tenantId)))
      .limit(1);
    if (!order) return { ok: false, error: "Order not found." };
    if (order.paymentMethod !== "cod") return { ok: false, error: "This isn't a cash-on-delivery order." };
    if (order.fulfillmentState !== "delivered") return { ok: false, error: "Mark the order delivered first." };

    // Pickup and own-rider orders may have no expectation yet: make one (no courier, no waybill).
    await tx
      .insert(gumapayCodExpectations)
      .values({
        orderId: order.id,
        tenantId: params.tenantId,
        expectedAmount: centavosToDecimal(codDueCentavos(order.total, order.giftCardAmount)),
        deliveredAt: now,
        dueBy: codDueBy(now, codWindowDays(null)),
      })
      .onConflictDoNothing();
    await tx
      .update(gumapayCodExpectations)
      .set(params.received ? { sellerReceivedAt: now, sellerReceivedBy: params.actorId, updatedAt: now } : { sellerReceivedAt: null, sellerReceivedBy: null, updatedAt: now })
      .where(and(eq(gumapayCodExpectations.orderId, order.id), eq(gumapayCodExpectations.tenantId, params.tenantId)));
    await reconcileShopInTx(tx, params.tenantId, now);
    const [after] = await tx
      .select({ status: gumapayCodExpectations.status })
      .from(gumapayCodExpectations)
      .where(and(eq(gumapayCodExpectations.orderId, order.id), eq(gumapayCodExpectations.tenantId, params.tenantId)))
      .limit(1);
    return { ok: true, status: after?.status ?? "expected" };
  });
  if (outcome.ok) {
    await recordAuditEvent({
      tenantId: params.tenantId,
      actorId: params.actorId,
      actorLabel: params.actorLabel ?? null,
      action: params.received ? "gumapay.cod_cash_received" : "gumapay.cod_cash_received_undone",
      entityType: "order",
      entityId: params.orderId,
      details: { status: outcome.status },
    });
  }
  return outcome;
}

/** A remittance line the seller says isn't theirs (or is already sorted): out of the review list. */
export async function dismissCodLine(params: { tenantId: string; lineId: string; actorId: string | null; actorLabel?: string | null }): Promise<boolean> {
  const updated = await getDb()
    .update(gumapayCodRemittanceLines)
    .set({ status: "dismissed", orderId: null })
    .where(
      and(
        eq(gumapayCodRemittanceLines.id, params.lineId),
        eq(gumapayCodRemittanceLines.tenantId, params.tenantId),
        inArray(gumapayCodRemittanceLines.status, ["unknown", "not_due"])
      )
    )
    .returning({ id: gumapayCodRemittanceLines.id });
  if (updated.length === 0) return false;
  await recordAuditEvent({
    tenantId: params.tenantId,
    actorId: params.actorId,
    actorLabel: params.actorLabel ?? null,
    action: "gumapay.cod_line_dismissed",
    entityType: "gumapay_cod_line",
    entityId: params.lineId,
    details: {},
  });
  return true;
}

// ─── Reading ────────────────────────────────────────────────────────────────

export interface OrderCodRemittance {
  status: GumapayCodStatus;
  expectedCentavos: number;
  remittedCentavos: number | null;
  feesCentavos: number | null;
  shortCentavos: number;
  deliveredAt: string;
  dueBy: string;
  remittedAt: string | null;
  source: GumapayCodSource | null;
  courier: string | null;
}

/** For the order card: each delivered COD order's remittance status. */
export async function codRemittanceForOrders(tenantId: string, orderIds: string[]): Promise<Map<string, OrderCodRemittance>> {
  const ids = [...new Set(orderIds)];
  const out = new Map<string, OrderCodRemittance>();
  if (ids.length === 0) return out;
  const rows = await getDb()
    .select({ e: gumapayCodExpectations, remittedAt: gumapayCodRemittanceLines.remittedAt, lineCreatedAt: gumapayCodRemittanceLines.createdAt })
    .from(gumapayCodExpectations)
    .leftJoin(gumapayCodRemittanceLines, eq(gumapayCodRemittanceLines.id, gumapayCodExpectations.remittanceLineId))
    .where(and(eq(gumapayCodExpectations.tenantId, tenantId), inArray(gumapayCodExpectations.orderId, ids)));
  for (const { e, remittedAt, lineCreatedAt } of rows) out.set(e.orderId, viewOf(e, remittedAt ?? lineCreatedAt ?? null));
  return out;
}

function viewOf(e: typeof gumapayCodExpectations.$inferSelect, remittedAt: Date | null): OrderCodRemittance {
  const expected = decimalToCentavos(e.expectedAmount);
  const remitted = e.remittedAmount === null ? null : decimalToCentavos(e.remittedAmount);
  return {
    status: e.status,
    expectedCentavos: expected,
    remittedCentavos: remitted,
    feesCentavos: e.feesAmount === null ? null : decimalToCentavos(e.feesAmount),
    shortCentavos: e.status === "short" ? codShortCentavos(expected, remitted) : 0,
    deliveredAt: e.deliveredAt.toISOString(),
    dueBy: e.dueBy.toISOString(),
    remittedAt: e.source === "seller" ? (e.sellerReceivedAt?.toISOString() ?? null) : (remittedAt?.toISOString() ?? null),
    source: e.source,
    courier: e.courier,
  };
}

export interface CodReportRow extends OrderCodRemittance {
  orderId: string;
  orderNumber: string;
}

export interface CodReviewLine {
  id: string;
  courier: string;
  waybill: string;
  collectedCentavos: number;
  feesCentavos: number;
  remittedAt: string | null;
  reference: string | null;
  status: Extract<GumapayCodLineStatus, "unknown" | "not_due">;
  orderNumber: string | null;
}

export interface CodReport {
  /** Owed by couriers right now (expected + overdue parcels): a receivable, not money GumaPay holds. */
  outstanding: { centavos: number; parcels: number };
  period: { remittedCentavos: number; feesCentavos: number; shortCentavos: number; shortParcels: number; overdueParcels: number; parcels: number };
  rows: CodReportRow[];
  review: CodReviewLine[];
}

/** Reports → COD remittance, for parcels delivered in [from, to). */
export async function getCodReport(tenantId: string, range: { from: Date; to: Date }): Promise<CodReport> {
  const db = getDb();
  const [open, rows, review] = await Promise.all([
    db
      .select({ c: sql<string>`coalesce(sum(${gumapayCodExpectations.expectedAmount}), 0)::text`, n: sql<number>`count(*)::int` })
      .from(gumapayCodExpectations)
      .where(and(eq(gumapayCodExpectations.tenantId, tenantId), inArray(gumapayCodExpectations.status, ["expected", "overdue"]))),
    db
      .select({ e: gumapayCodExpectations, orderNumber: orders.orderNumber, remittedAt: gumapayCodRemittanceLines.remittedAt, lineCreatedAt: gumapayCodRemittanceLines.createdAt })
      .from(gumapayCodExpectations)
      .innerJoin(orders, eq(orders.id, gumapayCodExpectations.orderId))
      .leftJoin(gumapayCodRemittanceLines, eq(gumapayCodRemittanceLines.id, gumapayCodExpectations.remittanceLineId))
      .where(
        and(
          eq(gumapayCodExpectations.tenantId, tenantId),
          gte(gumapayCodExpectations.deliveredAt, range.from),
          sql`${gumapayCodExpectations.deliveredAt} < ${range.to.toISOString()}::timestamptz`
        )
      )
      .orderBy(desc(gumapayCodExpectations.deliveredAt))
      .limit(1000),
    db
      .select({ l: gumapayCodRemittanceLines, orderNumber: orders.orderNumber })
      .from(gumapayCodRemittanceLines)
      .leftJoin(orders, eq(orders.id, gumapayCodRemittanceLines.orderId))
      .where(and(eq(gumapayCodRemittanceLines.tenantId, tenantId), inArray(gumapayCodRemittanceLines.status, ["unknown", "not_due"])))
      .orderBy(desc(gumapayCodRemittanceLines.createdAt))
      .limit(200),
  ]);

  const reportRows: CodReportRow[] = rows.map(({ e, orderNumber, remittedAt, lineCreatedAt }) => ({
    orderId: e.orderId,
    orderNumber,
    ...viewOf(e, remittedAt ?? lineCreatedAt ?? null),
  }));
  const period = { remittedCentavos: 0, feesCentavos: 0, shortCentavos: 0, shortParcels: 0, overdueParcels: 0, parcels: 0 };
  for (const r of reportRows) {
    if (r.status === "not_due") continue;
    period.parcels++;
    if (r.status === "remitted" || r.status === "short") {
      period.remittedCentavos += r.remittedCentavos ?? 0;
      period.feesCentavos += r.feesCentavos ?? 0;
    }
    if (r.status === "short") {
      period.shortCentavos += r.shortCentavos;
      period.shortParcels++;
    }
    if (r.status === "overdue") period.overdueParcels++;
  }
  return {
    outstanding: { centavos: decimalToCentavos(open[0]?.c ?? "0"), parcels: open[0]?.n ?? 0 },
    period,
    rows: reportRows,
    review: review.map(({ l, orderNumber }) => ({
      id: l.id,
      courier: l.courier,
      waybill: l.waybill,
      collectedCentavos: decimalToCentavos(l.collectedAmount),
      feesCentavos: decimalToCentavos(l.feesAmount),
      remittedAt: l.remittedAt?.toISOString() ?? null,
      reference: l.reference,
      status: l.status as "unknown" | "not_due",
      orderNumber: l.status === "not_due" ? (orderNumber ?? null) : null,
    })),
  };
}

/** Spec: shops without COD see no COD section. True once the shop has had a COD order or a COD parcel. */
export async function shopUsesCod(tenantId: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.tenantId, tenantId), eq(orders.paymentMethod, "cod")))
    .limit(1);
  return Boolean(row);
}

export interface ShopCodProblems {
  tenantId: string;
  overdue: number;
  short: number;
  shortCentavos: number;
}

/** For the weekly alert: shops with overdue or short parcels. */
export async function listShopsWithCodProblems(): Promise<ShopCodProblems[]> {
  // tenant-scope: system — weekly alert across shops; read only.
  const rows = (await getDb().execute(sql`
    select tenant_id,
      count(*) filter (where status = 'overdue')::int as overdue,
      count(*) filter (where status = 'short')::int as short,
      coalesce(sum(expected_amount - coalesce(remitted_amount, 0)) filter (where status = 'short'), 0)::text as short_amount
    from gumapay.cod_expectations
    where status in ('overdue', 'short')
    group by tenant_id
  `)) as unknown as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    tenantId: String(r.tenant_id),
    overdue: Number(r.overdue ?? 0),
    short: Number(r.short ?? 0),
    shortCentavos: decimalToCentavos(String(r.short_amount ?? "0")),
  }));
}

/** Test helper: a shop's expectation row, or null. */
export async function getCodExpectation(tenantId: string, orderId: string) {
  const [row] = await getDb()
    .select()
    .from(gumapayCodExpectations)
    .where(and(eq(gumapayCodExpectations.tenantId, tenantId), eq(gumapayCodExpectations.orderId, orderId)))
    .limit(1);
  return row ?? null;
}
