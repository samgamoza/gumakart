import { and, asc, desc, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { getDb } from "../client";
import { orders, paymentProofChecks, paymentTransactions, tenants, type PaymentProofCheckStatus, type PaymentProofFlag, type PaymentProofVerdict } from "../schema/index";
import type { ProofReferenceUse } from "../types/payment-proof";

/**
 * Phase 35a (docs/PHASE-35-SPEC.md): payment screenshot pre-check — queue, results, reference reuse.
 * Seller help only: nothing in this file changes an order's payment state.
 */

/** A buyer may re-upload; each order gets at most this many automatic checks. */
export const MAX_PROOF_CHECKS_PER_ORDER = 3;
/** A queued check that failed this many times is given up (the seller still has the screenshot). */
export const MAX_PROOF_CHECK_ATTEMPTS = 3;

/**
 * Monthly automatic checks per plan (spec decision D2, recommended values until Sam decides).
 * Legacy plans map to their nearest public plan. null = no cap (fair use).
 */
export const PROOF_CHECKS_PER_MONTH: Record<string, number | null> = {
  free: 100,
  starter: 500,
  growth: 500,
  pro_live: 2000,
  pro: 2000,
  enterprise_vibe: null,
};

export function proofCheckMonthlyCap(plan: string | null | undefined): number | null {
  const key = (plan ?? "free").toLowerCase();
  return key in PROOF_CHECKS_PER_MONTH ? PROOF_CHECKS_PER_MONTH[key]! : PROOF_CHECKS_PER_MONTH.free!;
}

/** Start of the current month in Manila, as a UTC instant. */
export function manilaMonthStart(now = new Date()): Date {
  const manila = new Date(now.getTime() + 8 * 3_600_000);
  return new Date(Date.UTC(manila.getUTCFullYear(), manila.getUTCMonth(), 1) - 8 * 3_600_000);
}

/** Queue a check for a proof the buyer just submitted. Never throws to the buyer's request. */
export async function queuePaymentProofCheck(params: { tenantId: string; orderId: string; proofUrl: string }): Promise<{ queued: boolean; reason?: string }> {
  const db = getDb();
  const existing = await db
    .select({ proofUrl: paymentProofChecks.proofUrl })
    .from(paymentProofChecks)
    .where(and(eq(paymentProofChecks.tenantId, params.tenantId), eq(paymentProofChecks.orderId, params.orderId)));
  if (existing.some((r) => r.proofUrl === params.proofUrl)) return { queued: false, reason: "same_image" };
  if (existing.length >= MAX_PROOF_CHECKS_PER_ORDER) return { queued: false, reason: "order_limit" };
  await db.insert(paymentProofChecks).values({ tenantId: params.tenantId, orderId: params.orderId, proofUrl: params.proofUrl });
  return { queued: true };
}

export interface QueuedProofCheck {
  id: string;
  tenantId: string;
  orderId: string;
  proofUrl: string;
  attempts: number;
  orderNumber: string;
  total: string;
  giftCardAmount: string;
  orderCreatedAt: Date;
  paymentMethod: string | null;
  paymentState: string | null;
  tenantSlug: string;
  plan: string | null;
  settingsJson: Record<string, unknown> | null;
}

export async function listQueuedPaymentProofChecks(limit = 20): Promise<QueuedProofCheck[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: paymentProofChecks.id,
      tenantId: paymentProofChecks.tenantId,
      orderId: paymentProofChecks.orderId,
      proofUrl: paymentProofChecks.proofUrl,
      attempts: paymentProofChecks.attempts,
      orderNumber: orders.orderNumber,
      total: orders.total,
      giftCardAmount: orders.giftCardAmount,
      orderCreatedAt: orders.createdAt,
      paymentMethod: orders.paymentMethod,
      paymentState: orders.paymentState,
      tenantSlug: tenants.slug,
      plan: tenants.subscriptionPlan,
      settingsJson: tenants.settingsJson,
    })
    .from(paymentProofChecks)
    .innerJoin(orders, and(eq(orders.id, paymentProofChecks.orderId), eq(orders.tenantId, paymentProofChecks.tenantId)))
    .innerJoin(tenants, eq(tenants.id, paymentProofChecks.tenantId))
    .where(eq(paymentProofChecks.status, "queued"))
    .orderBy(asc(paymentProofChecks.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, giftCardAmount: r.giftCardAmount ?? "0", settingsJson: (r.settingsJson ?? null) as Record<string, unknown> | null }));
}

/** Checks that used the model this Manila month (done or unreadable), for the plan cap. */
export async function countPaymentProofChecksThisMonth(tenantId: string, now = new Date()): Promise<number> {
  const db = getDb();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(paymentProofChecks)
    .where(
      and(
        eq(paymentProofChecks.tenantId, tenantId),
        gte(paymentProofChecks.createdAt, manilaMonthStart(now)),
        inArray(paymentProofChecks.status, ["done", "unreadable"])
      )
    );
  return row?.n ?? 0;
}

/**
 * Was this reference already used? Same shop: the order number (proof checks and references buyers
 * typed). Other shops: only a yes/no from proof checks, so nothing about another shop is revealed.
 * `reference` must already be normalised (upper-case letters and digits).
 */
export async function findProofReferenceUse(params: { tenantId: string; orderId: string; wallet: string; reference: string }): Promise<ProofReferenceUse> {
  const db = getDb();
  const walletKnown = !["unknown", "other"].includes(params.wallet);
  const walletMatch = walletKnown ? eq(paymentProofChecks.wallet, params.wallet) : undefined;
  const rows = await db
    .select({ tenantId: paymentProofChecks.tenantId, orderNumber: orders.orderNumber })
    .from(paymentProofChecks)
    .innerJoin(orders, eq(orders.id, paymentProofChecks.orderId))
    .where(and(eq(paymentProofChecks.reference, params.reference), ne(paymentProofChecks.orderId, params.orderId), walletMatch))
    .limit(20);
  let sameShopOrderNumber = rows.find((r) => r.tenantId === params.tenantId)?.orderNumber ?? null;
  const otherShop = rows.some((r) => r.tenantId !== params.tenantId);

  if (!sameShopOrderNumber) {
    const [typed] = await db
      .select({ orderNumber: orders.orderNumber })
      .from(paymentTransactions)
      .innerJoin(orders, eq(orders.id, paymentTransactions.orderId))
      .where(
        and(
          eq(paymentTransactions.tenantId, params.tenantId),
          ne(paymentTransactions.orderId, params.orderId),
          sql`upper(regexp_replace(${paymentTransactions.reference}, '[^A-Za-z0-9]', '', 'g')) = ${params.reference}`
        )
      )
      .limit(1);
    sameShopOrderNumber = typed?.orderNumber ?? null;
  }
  return { sameShopOrderNumber, otherShop };
}

export async function savePaymentProofCheckResult(params: {
  id: string;
  tenantId: string;
  status: Extract<PaymentProofCheckStatus, "done" | "unreadable">;
  verdict: PaymentProofVerdict;
  wallet: string;
  amount: number | null;
  reference: string | null;
  paidAt: Date | null;
  recipientName: string | null;
  recipientLast4: string | null;
  imageSoftware: string | null;
  flags: PaymentProofFlag[];
  model: string;
}): Promise<void> {
  const db = getDb();
  await db
    .update(paymentProofChecks)
    .set({
      status: params.status,
      verdict: params.verdict,
      wallet: params.wallet,
      amount: params.amount === null ? null : params.amount.toFixed(2),
      reference: params.reference,
      paidAt: params.paidAt,
      recipientName: params.recipientName,
      recipientLast4: params.recipientLast4,
      imageSoftware: params.imageSoftware,
      flags: params.flags,
      model: params.model,
      checkedAt: new Date(),
    })
    .where(and(eq(paymentProofChecks.id, params.id), eq(paymentProofChecks.tenantId, params.tenantId)));
}

/** Skip (cap, no AI key, already paid…) or record a failed attempt; gives up after MAX attempts. */
export async function markPaymentProofCheck(params: {
  id: string;
  tenantId: string;
  outcome: { skip: string } | { failedAttempt: true; attempts: number };
}): Promise<void> {
  const db = getDb();
  const set =
    "skip" in params.outcome
      ? { status: "skipped" as const, skipReason: params.outcome.skip.slice(0, 20), checkedAt: new Date() }
      : params.outcome.attempts + 1 >= MAX_PROOF_CHECK_ATTEMPTS
        ? { status: "failed" as const, attempts: params.outcome.attempts + 1, checkedAt: new Date() }
        : { attempts: params.outcome.attempts + 1 };
  await db
    .update(paymentProofChecks)
    .set(set)
    .where(and(eq(paymentProofChecks.id, params.id), eq(paymentProofChecks.tenantId, params.tenantId)));
}

/** Names read from receipts are kept 180 days; amounts, references and flags stay. */
export async function clearOldPaymentProofNames(now = new Date()): Promise<number> {
  const db = getDb();
  const cutoff = new Date(now.getTime() - 180 * 86_400_000);
  // tenant-scope: system — retention sweep across all shops, clears one personal field only.
  const rows = await db
    .update(paymentProofChecks)
    .set({ recipientName: null })
    .where(and(lt(paymentProofChecks.createdAt, cutoff), sql`${paymentProofChecks.recipientName} is not null`))
    .returning({ id: paymentProofChecks.id });
  return rows.length;
}

/** What the seller's order card shows. */
export interface SellerPaymentCheck {
  status: PaymentProofCheckStatus;
  verdict: PaymentProofVerdict | null;
  skipReason: string | null;
  wallet: string | null;
  amount: string | null;
  reference: string | null;
  paidAt: Date | null;
  recipientLast4: string | null;
  flags: PaymentProofFlag[];
  /** True when the reading came from the dev mock, not a real model. */
  mock: boolean;
}

/** Latest check per order (the newest screenshot is the one the seller looks at). */
export async function latestPaymentChecksForOrders(tenantId: string, orderIds: string[]): Promise<Map<string, SellerPaymentCheck>> {
  const out = new Map<string, SellerPaymentCheck>();
  if (orderIds.length === 0) return out;
  const db = getDb();
  let rows: Array<typeof paymentProofChecks.$inferSelect>;
  try {
    rows = await db
      .select()
      .from(paymentProofChecks)
      .where(and(eq(paymentProofChecks.tenantId, tenantId), inArray(paymentProofChecks.orderId, orderIds)))
      .orderBy(desc(paymentProofChecks.createdAt));
  } catch (error) {
    // The orders list must keep working if this code is deployed before migration 0051.
    console.error("[payment-proof-checks] could not read checks", error instanceof Error ? error.message : error);
    return out;
  }
  for (const r of rows) {
    if (out.has(r.orderId)) continue;
    out.set(r.orderId, {
      status: r.status,
      verdict: r.verdict ?? null,
      skipReason: r.skipReason,
      wallet: r.wallet,
      amount: r.amount,
      reference: r.reference,
      paidAt: r.paidAt,
      recipientLast4: r.recipientLast4,
      flags: r.flags ?? [],
      mock: r.model === "mock",
    });
  }
  return out;
}

/**
 * Buyer-facing: the only thing a buyer is ever told is a clear short payment on their latest
 * screenshot (wrong-recipient and reuse flags stay seller-only).
 */
export async function getBuyerPaymentShortNotice(tenantId: string, orderId: string): Promise<{ amountRead: number; amountDue: number } | null> {
  const db = getDb();
  const [row] = await db
    .select({
      status: paymentProofChecks.status,
      wallet: paymentProofChecks.wallet,
      amount: paymentProofChecks.amount,
      flags: paymentProofChecks.flags,
      model: paymentProofChecks.model,
      total: orders.total,
      giftCardAmount: orders.giftCardAmount,
      paymentState: orders.paymentState,
    })
    .from(paymentProofChecks)
    .innerJoin(orders, and(eq(orders.id, paymentProofChecks.orderId), eq(orders.tenantId, paymentProofChecks.tenantId)))
    .where(and(eq(paymentProofChecks.tenantId, tenantId), eq(paymentProofChecks.orderId, orderId)))
    .orderBy(desc(paymentProofChecks.createdAt))
    .limit(1);
  if (!row || row.status !== "done" || row.paymentState !== "pending_verification") return null;
  if (!row.wallet || row.wallet === "unknown" || row.wallet === "other" || row.amount === null) return null;
  if (!(row.flags ?? []).some((f) => f.code === "amount_short")) return null;
  return { amountRead: Number(row.amount), amountDue: Math.round((Number(row.total) - Number(row.giftCardAmount ?? 0)) * 100) / 100 };
}
