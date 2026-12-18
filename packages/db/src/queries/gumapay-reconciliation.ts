import { and, desc, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import {
  buildReconciliationReport,
  decimalToCentavos,
  type AccountKind,
  type ReconCodFacts,
  type ReconLineFacts,
  type ReconOrderFacts,
  type ReconciliationReport,
} from "@gumakart/gumapay";
import { getDb } from "../client";
import {
  gumapayCodExpectations,
  gumapayPaymentMatches,
  gumapayReconciliationRuns,
  gumapayTransactions,
  locations,
  orders,
  paymentTransactions,
  posStaff,
} from "../schema/index";
import { recordAuditEvent } from "./audit";
import { emitGumapayEvents } from "./gumapay-events";
import { accountKeyForPaymentMethod } from "./gumapay-qrph";

/**
 * Phase 36d (docs/PHASE-36-GUMAPAY-SPEC.md): Reports → Payment reconciliation. Reads orders, statement
 * lines and COD parcels for one period, hands the facts to the engine's report builder, and saves a
 * copy when the seller asks. Read-only on orders and payments; writes only `gumapay.reconciliation_runs`.
 */

/** Payment methods paid straight to the shop's own account (or through PayMongo with the same method). */
const DIRECT_METHODS: Record<AccountKind, string[]> = { gcash: ["gcash"], maya: ["paymaya", "maya"], bank: ["bank"] };
const ALL_DIRECT = Object.values(DIRECT_METHODS).flat();
const PAID_STATES = ["paid", "partially_refunded", "refunded"] as const;

/** A report holds at most this many rows per section; a longer period is refused (pick a shorter one). */
export const MAX_RECON_ROWS = 5000;

export class ReconciliationTooLargeError extends Error {
  constructor(readonly section: "orders" | "lines" | "cod") {
    super(`More than ${MAX_RECON_ROWS} ${section === "lines" ? "statement lines" : section === "cod" ? "COD parcels" : "orders"} in this period. Pick a shorter period.`);
  }
}

export interface ReconciliationFilter {
  account: AccountKind | null;
  locationId: string | null;
}

export async function buildShopReconciliation(tenantId: string, range: { from: Date; to: Date }, filter: ReconciliationFilter): Promise<ReconciliationReport> {
  const db = getDb();
  const methods = filter.account ? DIRECT_METHODS[filter.account] : ALL_DIRECT;

  // ── Orders meant to be paid by e-wallet or bank (checkout, chat link or a POS counter).
  const orderRows = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      paymentMethod: orders.paymentMethod,
      paymentState: orders.paymentState,
      total: orders.total,
      giftCardAmount: orders.giftCardAmount,
      createdAt: orders.createdAt,
      locationId: orders.locationId,
      locationName: locations.name,
      cashierId: orders.posStaffId,
      cashierName: posStaff.name,
    })
    .from(orders)
    .leftJoin(locations, and(eq(locations.id, orders.locationId), eq(locations.tenantId, tenantId)))
    .leftJoin(posStaff, and(eq(posStaff.id, orders.posStaffId), eq(posStaff.tenantId, tenantId)))
    .where(
      and(
        eq(orders.tenantId, tenantId),
        gte(orders.createdAt, range.from),
        lt(orders.createdAt, range.to),
        inArray(orders.paymentMethod, methods),
        or(isNull(orders.orderState), ne(orders.orderState, "cancelled")),
        isNull(orders.voidedAt),
        isNull(orders.externalOrderId),
        ...(filter.locationId ? [eq(orders.locationId, filter.locationId)] : [])
      )
    )
    .orderBy(orders.createdAt)
    .limit(MAX_RECON_ROWS + 1);
  if (orderRows.length > MAX_RECON_ROWS) throw new ReconciliationTooLargeError("orders");
  const orderIds = orderRows.map((o) => o.id);

  const [matchRows, gatewayRows] = orderIds.length
    ? await Promise.all([
        db
          .select({ orderId: gumapayPaymentMatches.orderId, outcome: gumapayPaymentMatches.outcome, amount: gumapayPaymentMatches.allocatedAmount })
          .from(gumapayPaymentMatches)
          .where(
            and(
              eq(gumapayPaymentMatches.tenantId, tenantId),
              inArray(gumapayPaymentMatches.orderId, orderIds),
              inArray(gumapayPaymentMatches.outcome, ["proposed", "confirmed", "reversed"])
            )
          ),
        db
          .selectDistinct({ orderId: paymentTransactions.orderId })
          .from(paymentTransactions)
          .where(
            and(
              eq(paymentTransactions.tenantId, tenantId),
              inArray(paymentTransactions.orderId, orderIds),
              eq(paymentTransactions.gateway, "paymongo"),
              eq(paymentTransactions.status, "paid")
            )
          ),
      ])
    : [[], []];
  const sums = new Map<string, { confirmed: number; proposed: number; reversed: boolean }>();
  for (const m of matchRows) {
    const s = sums.get(m.orderId) ?? { confirmed: 0, proposed: 0, reversed: false };
    if (m.outcome === "confirmed") s.confirmed += decimalToCentavos(m.amount);
    else if (m.outcome === "proposed") s.proposed += decimalToCentavos(m.amount);
    else s.reversed = true;
    sums.set(m.orderId, s);
  }
  const viaGateway = new Set(gatewayRows.map((g) => g.orderId));

  const orderFacts: ReconOrderFacts[] = orderRows.map((o) => {
    const s = sums.get(o.id) ?? { confirmed: 0, proposed: 0, reversed: false };
    const due = Math.max(0, decimalToCentavos(o.total) - decimalToCentavos(o.giftCardAmount ?? "0"));
    return {
      orderId: o.id,
      orderNumber: o.orderNumber,
      accountKind: accountKeyForPaymentMethod(o.paymentMethod ?? ""),
      createdAt: o.createdAt.toISOString(),
      dueCentavos: due,
      paid: (PAID_STATES as readonly string[]).includes(o.paymentState ?? ""),
      paidByGateway: viaGateway.has(o.id),
      confirmedCentavos: s.confirmed,
      proposedCentavos: s.proposed,
      // A reversal counts while what's left on the order doesn't cover it.
      reversed: s.reversed && s.confirmed + s.proposed < due,
      locationId: o.locationId,
      locationName: o.locationName,
      cashierId: o.cashierId,
      cashierName: o.cashierName,
    };
  });

  const omitted: ReconciliationReport["omitted"] = [];

  // ── Incoming statement lines. They belong to an account, not a branch.
  let lineFacts: ReconLineFacts[] | null = null;
  if (filter.locationId) {
    omitted.push({ section: "lines", reason: "Statement lines belong to an account, not a branch, so they're left out when a branch is picked." });
  } else {
    const lines = await db
      .select({
        id: gumapayTransactions.id,
        accountKey: gumapayTransactions.accountKey,
        occurredAt: gumapayTransactions.occurredAt,
        amount: gumapayTransactions.amount,
        status: gumapayTransactions.status,
        providerReference: gumapayTransactions.providerReference,
      })
      .from(gumapayTransactions)
      .where(
        and(
          eq(gumapayTransactions.tenantId, tenantId),
          eq(gumapayTransactions.direction, "in"),
          gte(gumapayTransactions.occurredAt, range.from),
          lt(gumapayTransactions.occurredAt, range.to),
          ...(filter.account ? [eq(gumapayTransactions.accountKey, filter.account)] : [])
        )
      )
      .orderBy(gumapayTransactions.occurredAt)
      .limit(MAX_RECON_ROWS + 1);
    if (lines.length > MAX_RECON_ROWS) throw new ReconciliationTooLargeError("lines");
    const lineIds = lines.map((l) => l.id);
    const allocations = lineIds.length
      ? await db
          .select({ transactionId: gumapayPaymentMatches.transactionId, orderNumber: orders.orderNumber })
          .from(gumapayPaymentMatches)
          .innerJoin(orders, and(eq(orders.id, gumapayPaymentMatches.orderId), eq(orders.tenantId, tenantId)))
          .where(
            and(
              eq(gumapayPaymentMatches.tenantId, tenantId),
              inArray(gumapayPaymentMatches.transactionId, lineIds),
              inArray(gumapayPaymentMatches.outcome, ["proposed", "confirmed"])
            )
          )
      : [];
    const numbers = new Map<string, string[]>();
    for (const a of allocations) numbers.set(a.transactionId, [...(numbers.get(a.transactionId) ?? []), a.orderNumber]);
    lineFacts = lines.map((l) => ({
      lineId: l.id,
      accountKind: (["gcash", "maya", "bank"] as const).find((k) => k === l.accountKey) ?? null,
      occurredAt: l.occurredAt.toISOString(),
      amountCentavos: decimalToCentavos(l.amount),
      status: l.status,
      providerReference: l.providerReference,
      orderNumbers: (numbers.get(l.id) ?? []).sort(),
    }));
  }

  // ── COD parcels delivered in the period. COD isn't an e-wallet or bank account.
  let codFacts: ReconCodFacts[] | null = null;
  if (filter.account) {
    omitted.push({ section: "cod", reason: "COD cash isn't paid into an e-wallet or bank account, so COD parcels are left out when an account is picked." });
  } else {
    const parcels = await db
      .select({
        e: gumapayCodExpectations,
        orderNumber: orders.orderNumber,
        locationId: orders.locationId,
        locationName: locations.name,
      })
      .from(gumapayCodExpectations)
      .innerJoin(orders, and(eq(orders.id, gumapayCodExpectations.orderId), eq(orders.tenantId, tenantId)))
      .leftJoin(locations, and(eq(locations.id, orders.locationId), eq(locations.tenantId, tenantId)))
      .where(
        and(
          eq(gumapayCodExpectations.tenantId, tenantId),
          gte(gumapayCodExpectations.deliveredAt, range.from),
          lt(gumapayCodExpectations.deliveredAt, range.to),
          ...(filter.locationId ? [eq(orders.locationId, filter.locationId)] : [])
        )
      )
      .orderBy(gumapayCodExpectations.deliveredAt)
      .limit(MAX_RECON_ROWS + 1);
    if (parcels.length > MAX_RECON_ROWS) throw new ReconciliationTooLargeError("cod");
    codFacts = parcels.map(({ e, orderNumber, locationId, locationName }) => ({
      orderId: e.orderId,
      orderNumber,
      courier: e.courier ?? "other",
      waybill: e.waybill,
      deliveredAt: e.deliveredAt.toISOString(),
      expectedCentavos: decimalToCentavos(e.expectedAmount),
      remittedCentavos: e.remittedAmount === null ? null : decimalToCentavos(e.remittedAmount),
      feesCentavos: e.feesAmount === null ? null : decimalToCentavos(e.feesAmount),
      status: e.status,
      locationId,
      locationName,
    }));
  }

  return buildReconciliationReport({
    period: range,
    account: filter.account,
    locationId: filter.locationId,
    orders: orderFacts,
    lines: lineFacts,
    cod: codFacts,
    omitted,
  });
}

/** The shop's branches, for the report's branch picker. */
export async function listReconciliationBranches(tenantId: string): Promise<Array<{ id: string; name: string }>> {
  return getDb()
    .select({ id: locations.id, name: locations.name })
    .from(locations)
    .where(eq(locations.tenantId, tenantId))
    .orderBy(locations.name);
}

/** Is this branch the shop's own? (A foreign id in the URL must not filter another shop's orders.) */
export async function isShopBranch(tenantId: string, locationId: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: locations.id })
    .from(locations)
    .where(and(eq(locations.id, locationId), eq(locations.tenantId, tenantId)))
    .limit(1);
  return Boolean(row);
}

// ─── Saved runs ─────────────────────────────────────────────────────────────

export interface ReconciliationRunRow {
  id: string;
  periodFrom: string;
  periodTo: string;
  periodLabel: string;
  account: string | null;
  locationId: string | null;
  totals: ReconciliationReport["totals"];
  rowCount: number;
  createdByName: string | null;
  createdAt: string;
}

function runRow(r: typeof gumapayReconciliationRuns.$inferSelect): ReconciliationRunRow {
  return {
    id: r.id,
    periodFrom: r.periodFrom.toISOString(),
    periodTo: r.periodTo.toISOString(),
    periodLabel: r.periodLabel,
    account: r.accountKey,
    locationId: r.locationId,
    totals: r.totalsJson as unknown as ReconciliationReport["totals"],
    rowCount: r.rowCount,
    createdByName: r.createdByName,
    createdAt: r.createdAt.toISOString(),
  };
}

/**
 * Builds the report and saves it as it is now. The copy never changes: confirming, undoing or
 * reversing a match later doesn't touch it. Sends `reconciliation.completed` to subscribed webhooks.
 */
export async function saveReconciliationRun(input: {
  tenantId: string;
  actorId: string | null;
  actorLabel: string | null;
  range: { from: Date; to: Date; label: string };
  filter: ReconciliationFilter;
}): Promise<{ run: ReconciliationRunRow; report: ReconciliationReport }> {
  const report = await buildShopReconciliation(input.tenantId, input.range, input.filter);
  const rowCount = report.rows.orders.length + report.rows.lines.length + report.rows.cod.length;
  const saved = await getDb().transaction(async (tx) => {
    const [row] = await tx
      .insert(gumapayReconciliationRuns)
      .values({
        tenantId: input.tenantId,
        periodFrom: input.range.from,
        periodTo: input.range.to,
        periodLabel: input.range.label.slice(0, 60),
        accountKey: input.filter.account,
        locationId: input.filter.locationId,
        totalsJson: report.totals as unknown as Record<string, unknown>,
        reportJson: report as unknown as Record<string, unknown>,
        rowCount,
        createdBy: input.actorId,
        createdByName: input.actorLabel?.slice(0, 80) ?? null,
      })
      .returning();
    const run = runRow(row!);
    await emitGumapayEvents(tx, input.tenantId, [
      {
        event: "reconciliation.completed",
        entityType: "gumapay_report",
        entityId: run.id,
        object: {
          id: run.id,
          period: { from: run.periodFrom, to: run.periodTo, label: run.periodLabel },
          account: run.account,
          location_id: run.locationId,
          totals: centavoTotalsToPesos(report.totals),
          row_count: rowCount,
        },
      },
    ]);
    await recordAuditEvent(
      {
        tenantId: input.tenantId,
        actorId: input.actorId,
        actorLabel: input.actorLabel,
        action: "gumapay.reconciliation_saved",
        entityType: "gumapay_report",
        entityId: run.id,
        details: { period: run.periodLabel, account: run.account, locationId: run.locationId, rows: rowCount },
      },
      tx
    );
    return run;
  });
  return { run: saved, report };
}

/** Webhook payloads use peso strings ("1250.00"), like the rest of the public API. */
function centavoTotalsToPesos(totals: ReconciliationReport["totals"]): Record<string, unknown> {
  const conv = (v: unknown): unknown => {
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (typeof o.count === "number" && typeof o.centavos === "number") return { count: o.count, amount: (o.centavos / 100).toFixed(2) };
      return Object.fromEntries(
        Object.entries(o).map(([k, x]) => (typeof x === "number" && k.endsWith("Centavos") ? [k.replace(/Centavos$/, "_amount"), (x / 100).toFixed(2)] : [k, conv(x)]))
      );
    }
    return v;
  };
  return conv(totals) as Record<string, unknown>;
}

export async function listReconciliationRuns(tenantId: string, limit = 20): Promise<ReconciliationRunRow[]> {
  const rows = await getDb()
    .select()
    .from(gumapayReconciliationRuns)
    .where(eq(gumapayReconciliationRuns.tenantId, tenantId))
    .orderBy(desc(gumapayReconciliationRuns.createdAt))
    .limit(limit);
  return rows.map(runRow);
}

/** A saved run exactly as it was saved, or null (also for another shop's run). */
export async function getReconciliationRun(tenantId: string, runId: string): Promise<{ run: ReconciliationRunRow; report: ReconciliationReport } | null> {
  const [row] = await getDb()
    .select()
    .from(gumapayReconciliationRuns)
    .where(and(eq(gumapayReconciliationRuns.id, runId), eq(gumapayReconciliationRuns.tenantId, tenantId)))
    .limit(1);
  if (!row) return null;
  return { run: runRow(row), report: row.reportJson as unknown as ReconciliationReport };
}

/** Is there anything to reconcile? (Hides the report for shops with no direct-payment or COD orders.) */
export async function shopUsesReconciliation(tenantId: string): Promise<boolean> {
  const rows = (await getDb().execute(sql`
    select exists (
      select 1 from orders where tenant_id = ${tenantId} and payment_method in ('gcash', 'paymaya', 'maya', 'bank', 'cod')
    ) as used
  `)) as unknown as Array<{ used: boolean }>;
  return Boolean(rows[0]?.used);
}
