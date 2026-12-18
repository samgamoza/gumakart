import { and, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import {
  decimalToCentavos,
  findOrderKeys,
  matchPayments,
  orderNumberKey,
  orderNumberPrefix,
  type AccountKind,
  type Allocation,
  type ExistingAllocation,
  type LineOutcome,
  type MatchLine,
  type MatchOrder,
  type SettledLine,
} from "@gumakart/gumapay";
import { getDb } from "../client";
import {
  gumapayPaymentMatches,
  gumapayTransactions,
  orders,
  paymentProofChecks,
  paymentTransactions,
  tenants,
  type GumapayMatchRule,
  type GumapayTxnStatus,
} from "../schema/index";
import { recordAuditEvent } from "./audit";
import { emitMatchingEvents, type OrderRef } from "./gumapay-events";
import { accountKeyForPaymentMethod } from "./gumapay-qrph";

/**
 * Phase 36b (docs/PHASE-36-GUMAPAY-SPEC.md): runs the GumaPay matcher for one shop and saves the result.
 *
 * This file only writes GumaPay's own tables (gumapay.transactions, gumapay.payment_matches). It never
 * changes an order, a payment row or a wallet, and it never calls an order action: a match is a
 * proposal until the seller confirms it (queries/gumapay-decisions.ts). A guard test checks this.
 */

type Db = ReturnType<typeof getDb>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Open lines older than this are no longer matched (they stay in reports). */
const LINE_WINDOW_DAYS = 60;
/** Candidate orders: placed in the last N days. */
const ORDER_WINDOW_DAYS = 45;
const OPEN_STATUSES: GumapayTxnStatus[] = ["unmatched", "proposed", "partial", "ambiguous"];
const PAYABLE = ["unpaid", "pending_verification"] as const;
const MANUAL_METHODS = ["gcash", "paymaya", "maya", "bank"];

/** Serialises matching and seller decisions per shop: the same line can't be allocated twice. */
export async function lockShopMatching(tx: Tx, tenantId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('gumapay-match'), hashtext(${tenantId}))`);
}

/** `bank:2` → `bank`; the engine compares accounts by kind. */
function kindOf(accountKey: string): AccountKind | null {
  const kind = accountKey.split(":")[0];
  return kind === "gcash" || kind === "maya" || kind === "bank" ? kind : null;
}

/** Same prefix rule as order creation (orders.ts / pos.ts / marketplaces.ts). */
function slugPrefix(slug: string): string {
  return slug.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) || "ORD";
}

/** States Confirm payment accepts (order-state.ts PAYABLE, plus COD still due: a COD buyer who paid by GCash). */
const CONFIRMABLE = ["unpaid", "pending_verification", "failed", "cod_due"];

function orderStateFor(row: { orderState: string | null; paymentState: string | null }): MatchOrder["state"] {
  if (row.orderState === "open" && CONFIRMABLE.includes(row.paymentState ?? "")) return "open";
  if (row.paymentState === "paid" || row.paymentState === "refunded" || row.orderState === "completed") return "paid";
  return "cancelled";
}

export interface MatchRunResult {
  lines: number;
  proposed: number;
  partial: number;
  review: number;
  reversed: number;
  /** Rows written (0 = nothing changed since the last run). */
  changed: number;
}

const EMPTY: MatchRunResult = { lines: 0, proposed: 0, partial: 0, review: 0, reversed: 0, changed: 0 };

/** Runs the matcher for one shop. Safe to run any number of times. */
export async function runPaymentMatching(tenantId: string, now = new Date()): Promise<MatchRunResult> {
  const db = getDb();
  const result = await db.transaction(async (tx) => {
    await lockShopMatching(tx, tenantId);

    const lineRows = await tx
      .select()
      .from(gumapayTransactions)
      .where(
        and(
          eq(gumapayTransactions.tenantId, tenantId),
          inArray(gumapayTransactions.status, OPEN_STATUSES),
          gte(gumapayTransactions.occurredAt, new Date(now.getTime() - LINE_WINDOW_DAYS * 86_400_000))
        )
      );
    if (lineRows.length === 0) return EMPTY;

    const toLine = (r: (typeof lineRows)[number]): MatchLine | null => {
      const kind = kindOf(r.accountKey);
      if (!kind) return null;
      return {
        id: r.id,
        accountKind: kind,
        direction: r.direction,
        amountCentavos: decimalToCentavos(r.amount),
        occurredAt: r.occurredAt,
        providerReference: r.providerReference,
        memo: r.memo,
      };
    };
    const openLines = lineRows.map(toLine).filter((l): l is MatchLine => l !== null);

    // Candidate orders: open, unpaid or waiting for verification, paid by direct transfer.
    const candidateRows = await tx
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        paymentMethod: orders.paymentMethod,
        orderState: orders.orderState,
        paymentState: orders.paymentState,
        total: orders.total,
        giftCardAmount: orders.giftCardAmount,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(
        and(
          eq(orders.tenantId, tenantId),
          eq(orders.orderState, "open"),
          inArray(orders.paymentState, [...PAYABLE]),
          inArray(orders.paymentMethod, MANUAL_METHODS),
          gte(orders.createdAt, new Date(now.getTime() - ORDER_WINDOW_DAYS * 86_400_000))
        )
      )
      .limit(1000);

    // Orders that a line names by number, whatever their state ("paid to a closed order").
    const [tenant] = await tx.select({ slug: tenants.slug }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    const prefixes = new Set<string>();
    if (tenant) prefixes.add(slugPrefix(tenant.slug));
    for (const o of candidateRows) {
      const p = orderNumberPrefix(o.orderNumber);
      if (p) prefixes.add(p);
    }
    const namedNumbers = new Set<string>();
    for (const l of openLines) {
      for (const key of findOrderKeys(`${l.memo ?? ""} ${l.providerReference ?? ""}`, prefixes)) {
        const [prefix, n] = key.split("#");
        namedNumbers.add(`${prefix}-${String(n).padStart(4, "0")}`);
      }
    }
    const known = new Set(candidateRows.map((o) => o.id));
    const namedRows = namedNumbers.size
      ? (
          await tx
            .select({
              id: orders.id,
              orderNumber: orders.orderNumber,
              paymentMethod: orders.paymentMethod,
              orderState: orders.orderState,
              paymentState: orders.paymentState,
              total: orders.total,
              giftCardAmount: orders.giftCardAmount,
              createdAt: orders.createdAt,
            })
            .from(orders)
            .where(and(eq(orders.tenantId, tenantId), inArray(orders.orderNumber, [...namedNumbers])))
        ).filter((o) => !known.has(o.id))
      : [];
    const orderRows = [...candidateRows, ...namedRows];
    const orderIds = orderRows.map((o) => o.id);

    // References the buyer typed, and the ones the Phase 35a check read from screenshots.
    const proofRefs = new Map<string, string[]>();
    if (orderIds.length) {
      const typed = await tx
        .select({ orderId: paymentTransactions.orderId, reference: paymentTransactions.reference })
        .from(paymentTransactions)
        .where(and(eq(paymentTransactions.tenantId, tenantId), inArray(paymentTransactions.orderId, orderIds), isNotNull(paymentTransactions.reference)));
      const read = await tx
        .select({ orderId: paymentProofChecks.orderId, reference: paymentProofChecks.reference })
        .from(paymentProofChecks)
        .where(and(eq(paymentProofChecks.tenantId, tenantId), inArray(paymentProofChecks.orderId, orderIds), isNotNull(paymentProofChecks.reference)));
      for (const r of [...typed, ...read]) {
        if (!r.reference) continue;
        const list = proofRefs.get(r.orderId) ?? [];
        list.push(r.reference);
        proofRefs.set(r.orderId, list);
      }
    }

    const matchOrders: MatchOrder[] = orderRows.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      accountKind: accountKeyForPaymentMethod(o.paymentMethod ?? ""),
      state: orderStateFor(o),
      dueCentavos: Math.max(0, decimalToCentavos(o.total) - decimalToCentavos(o.giftCardAmount ?? "0")),
      createdAt: o.createdAt,
      proofReferences: proofRefs.get(o.id) ?? [],
    }));

    // Allocations that exist now, and pairs the seller rejected.
    const lineIds = openLines.map((l) => l.id);
    const matchRows = await tx
      .select()
      .from(gumapayPaymentMatches)
      .where(
        and(
          eq(gumapayPaymentMatches.tenantId, tenantId),
          inArray(gumapayPaymentMatches.outcome, ["proposed", "confirmed", "rejected"]),
          orderIds.length
            ? sql`(${inArray(gumapayPaymentMatches.transactionId, lineIds)} or ${inArray(gumapayPaymentMatches.orderId, orderIds)})`
            : inArray(gumapayPaymentMatches.transactionId, lineIds)
        )
      );
    const live = matchRows.filter((m) => m.outcome === "proposed" || m.outcome === "confirmed");
    const allocations: ExistingAllocation[] = live.map((m) => ({
      lineId: m.transactionId,
      orderId: m.orderId,
      amountCentavos: decimalToCentavos(m.allocatedAmount),
      rule: m.rule,
      outcome: m.outcome as "proposed" | "confirmed",
    }));
    const rejectedPairs = matchRows.filter((m) => m.outcome === "rejected").map((m) => ({ lineId: m.transactionId, orderId: m.orderId }));

    // Settled incoming lines that an outgoing line might reverse.
    const outRefs = openLines.filter((l) => l.direction === "out" && l.providerReference).map((l) => l.providerReference!);
    const settledRows = outRefs.length
      ? await tx
          .select()
          .from(gumapayTransactions)
          .where(
            and(
              eq(gumapayTransactions.tenantId, tenantId),
              eq(gumapayTransactions.direction, "in"),
              inArray(gumapayTransactions.status, ["matched", "ignored", "reversed"]),
              inArray(gumapayTransactions.providerReference, outRefs)
            )
          )
      : [];
    const settledLines: SettledLine[] = settledRows
      .map((r) => {
        const l = toLine(r);
        return l ? { ...l, status: r.status as SettledLine["status"] } : null;
      })
      .filter((l): l is SettledLine => l !== null);

    const plan = matchPayments({ openLines, settledLines, orders: matchOrders, allocations, rejectedPairs });

    const orderInfo = new Map(matchOrders.map((o) => [o.id, { orderNumber: o.orderNumber, dueCentavos: o.dueCentavos }]));
    return applyPlan(tx, tenantId, now, { lineRows, live, plan, orderInfo });
  });

  if (result.changed > 0) {
    await recordAuditEvent({
      tenantId,
      actorId: null,
      actorLabel: "GumaPay matcher",
      action: "gumapay.matching_run",
      entityType: "gumapay_matching",
      entityId: tenantId,
      details: { ...result },
    });
  }
  return result;
}

async function applyPlan(
  tx: Tx,
  tenantId: string,
  now: Date,
  input: {
    lineRows: Array<typeof gumapayTransactions.$inferSelect>;
    live: Array<typeof gumapayPaymentMatches.$inferSelect>;
    plan: ReturnType<typeof matchPayments>;
    orderInfo: Map<string, OrderRef>;
  }
): Promise<MatchRunResult> {
  const { lineRows, live, plan } = input;
  // Phase 36d: webhook events for what this run newly found (written in this transaction).
  const reviewLines: Array<{ line: (typeof lineRows)[number]; orderIds: string[]; reason: string | null }> = [];
  const reversals: Array<{ line: (typeof lineRows)[number]; reversesLineId: string }> = [];
  let changed = 0;
  const outcomeByLine = new Map<string, LineOutcome>(plan.lines.map((l) => [l.lineId, l]));
  const desiredByLine = new Map<string, Allocation>(plan.proposals.map((p) => [p.lineId, p]));

  // 1. Withdraw live proposals the plan no longer wants (the seller's own links stay unless reversed).
  const keepIds = new Set<string>();
  for (const m of live) {
    if (m.outcome !== "proposed") continue;
    const outcome = outcomeByLine.get(m.transactionId);
    if (outcome?.state === "reversed") {
      await tx
        .update(gumapayPaymentMatches)
        .set({ outcome: "reversed", decidedAt: now })
        .where(and(eq(gumapayPaymentMatches.id, m.id), eq(gumapayPaymentMatches.tenantId, tenantId)));
      changed += 1;
      continue;
    }
    if (m.rule === "manual") {
      keepIds.add(m.transactionId);
      continue;
    }
    const want = desiredByLine.get(m.transactionId);
    if (want && want.orderId === m.orderId && want.rule === m.rule && decimalToCentavos(m.allocatedAmount) === want.amountCentavos) {
      keepIds.add(m.transactionId);
      continue;
    }
    await tx
      .update(gumapayPaymentMatches)
      .set({ outcome: "superseded", decidedAt: now })
      .where(and(eq(gumapayPaymentMatches.id, m.id), eq(gumapayPaymentMatches.tenantId, tenantId)));
    changed += 1;
  }

  // 2. New proposals.
  const toInsert = plan.proposals.filter((p) => !keepIds.has(p.lineId));
  if (toInsert.length) {
    await tx.insert(gumapayPaymentMatches).values(
      toInsert.map((p) => ({
        tenantId,
        transactionId: p.lineId,
        orderId: p.orderId,
        allocatedAmount: (p.amountCentavos / 100).toFixed(2),
        rule: p.rule as GumapayMatchRule,
        outcome: "proposed" as const,
      }))
    );
    changed += toInsert.length;
  }

  // 3. Settled payments that were reversed: flag their confirmed match. The order is not touched.
  if (plan.reversedSettledLineIds.length) {
    await tx
      .update(gumapayPaymentMatches)
      .set({ outcome: "reversed", decidedAt: now })
      .where(
        and(
          eq(gumapayPaymentMatches.tenantId, tenantId),
          inArray(gumapayPaymentMatches.transactionId, plan.reversedSettledLineIds),
          eq(gumapayPaymentMatches.outcome, "confirmed")
        )
      );
    const flipped = await tx
      .update(gumapayTransactions)
      .set({ status: "reversed" })
      .where(and(eq(gumapayTransactions.tenantId, tenantId), inArray(gumapayTransactions.id, plan.reversedSettledLineIds)))
      .returning({ id: gumapayTransactions.id });
    changed += flipped.length;
  }

  // 4. Line states, written only when they changed.
  const counts = { proposed: 0, partial: 0, review: 0, reversed: 0 };
  for (const row of lineRows) {
    const o = outcomeByLine.get(row.id);
    if (!o) continue; // a line the seller linked: left as it is
    if (o.state === "proposed") counts.proposed += 1;
    else if (o.state === "partial") counts.partial += 1;
    else if (o.state === "ambiguous") counts.review += 1;
    else if (o.state === "reversed") counts.reversed += 1;

    const next = {
      status: o.state as GumapayTxnStatus,
      reviewReason: o.reviewReason,
      reviewOrderIds: o.orderIds,
      reversesTransactionId: o.reversesLineId ?? null,
    };
    const same =
      row.status === next.status &&
      row.reviewReason === next.reviewReason &&
      JSON.stringify(row.reviewOrderIds ?? []) === JSON.stringify(next.reviewOrderIds) &&
      (row.reversesTransactionId ?? null) === next.reversesTransactionId;
    if (same) continue;
    if (next.status === "ambiguous" && row.status !== "ambiguous") reviewLines.push({ line: row, orderIds: next.reviewOrderIds, reason: next.reviewReason ?? null });
    if (next.status === "reversed" && row.status !== "reversed" && row.direction === "out" && next.reversesTransactionId) {
      reversals.push({ line: row, reversesLineId: next.reversesTransactionId });
    }
    await tx
      .update(gumapayTransactions)
      .set(next)
      .where(and(eq(gumapayTransactions.id, row.id), eq(gumapayTransactions.tenantId, tenantId)));
    changed += 1;
  }

  await emitMatchingEvents(tx, tenantId, {
    proposals: toInsert,
    reviewLines,
    reversals,
    lineById: new Map(lineRows.map((r) => [r.id, r])),
    orderInfo: input.orderInfo,
  });

  return { lines: lineRows.length, ...counts, changed };
}

/** Cron: every shop with open lines, one at a time. Returns the totals. */
export async function runPaymentMatchingForAllShops(now = new Date()): Promise<MatchRunResult & { shops: number; failed: number }> {
  const db = getDb();
  // tenant-scope: system — the cron lists which shops have open lines, then matches each shop on its own.
  const shops = await db
    .selectDistinct({ tenantId: gumapayTransactions.tenantId })
    .from(gumapayTransactions)
    .where(
      and(
        inArray(gumapayTransactions.status, OPEN_STATUSES),
        gte(gumapayTransactions.occurredAt, new Date(now.getTime() - LINE_WINDOW_DAYS * 86_400_000))
      )
    );
  const total = { ...EMPTY, shops: shops.length, failed: 0 };
  for (const { tenantId } of shops) {
    try {
      const r = await runPaymentMatching(tenantId, now);
      total.lines += r.lines;
      total.proposed += r.proposed;
      total.partial += r.partial;
      total.review += r.review;
      total.reversed += r.reversed;
      total.changed += r.changed;
    } catch (error) {
      total.failed += 1;
      console.error("[gumapay matching]", tenantId, error instanceof Error ? error.message.slice(0, 300) : error);
    }
  }
  return total;
}
