import { and, desc, eq, isNotNull } from "drizzle-orm";
import { buildOrderQrph, parseAmount, parseQrph, type AccountKind } from "@gumakart/gumapay";
import { getDb } from "../client";
import { gumapayQrphSources, type GumapayQrphKind } from "../schema/index";
import { recordAuditEvent } from "./audit";

/**
 * Phase 36e (docs/PHASE-36-GUMAPAY-SPEC.md): the shop's own QR Ph codes ("Scan to pay").
 * GumaPay edits only the amount and reference of a code the shop's bank or e-wallet issued; money goes
 * straight to the shop. Buyers see a code only after the seller's ₱1 test payment worked.
 */

export interface QrphSourceRow {
  id: string;
  accountKey: string;
  payload: string;
  merchantName: string | null;
  kind: GumapayQrphKind;
  verifiedAt: Date | null;
  createdAt: Date;
}

const columns = {
  id: gumapayQrphSources.id,
  accountKey: gumapayQrphSources.accountKey,
  payload: gumapayQrphSources.payload,
  merchantName: gumapayQrphSources.merchantName,
  kind: gumapayQrphSources.kind,
  verifiedAt: gumapayQrphSources.verifiedAt,
  createdAt: gumapayQrphSources.createdAt,
};

export async function listQrphSources(tenantId: string): Promise<QrphSourceRow[]> {
  return getDb()
    .select(columns)
    .from(gumapayQrphSources)
    .where(and(eq(gumapayQrphSources.tenantId, tenantId), eq(gumapayQrphSources.isActive, true)))
    .orderBy(desc(gumapayQrphSources.createdAt));
}

export type SaveQrphOutcome = { ok: true; source: QrphSourceRow } | { ok: false; problem: string };

/** Saves the shop's code for one account, replacing the previous one. The new code starts unverified. */
export async function saveQrphSource(input: { tenantId: string; userId: string | null; actorLabel?: string | null; accountKey: AccountKind; payload: string }): Promise<SaveQrphOutcome> {
  const parsed = parseQrph(input.payload);
  if (!parsed.ok) return { ok: false, problem: parsed.problem };

  const source = await getDb().transaction(async (tx) => {
    await tx
      .update(gumapayQrphSources)
      .set({ isActive: false })
      .where(
        and(
          eq(gumapayQrphSources.tenantId, input.tenantId),
          eq(gumapayQrphSources.accountKey, input.accountKey),
          eq(gumapayQrphSources.isActive, true)
        )
      );
    const [row] = await tx
      .insert(gumapayQrphSources)
      .values({
        tenantId: input.tenantId,
        accountKey: input.accountKey,
        payload: input.payload.trim(),
        merchantName: parsed.qr.merchantName?.slice(0, 25) ?? null,
        kind: parsed.qr.kind,
        createdBy: input.userId,
      })
      .returning(columns);
    return row!;
  });

  await recordAuditEvent({
    tenantId: input.tenantId,
    actorId: input.userId,
    actorLabel: input.actorLabel ?? null,
    action: "gumapay.qrph_saved",
    entityType: "gumapay_qrph_source",
    entityId: source.id,
    details: { accountKey: input.accountKey, kind: source.kind, merchantName: source.merchantName },
  });
  return { ok: true, source };
}

/** The seller confirms the ₱1 test arrived with the amount filled in: buyers may now see the code. */
export async function verifyQrphSource(input: { tenantId: string; id: string; userId: string | null; actorLabel?: string | null }): Promise<boolean> {
  const updated = await getDb()
    .update(gumapayQrphSources)
    .set({ verifiedAt: new Date(), verifiedBy: input.userId })
    .where(and(eq(gumapayQrphSources.id, input.id), eq(gumapayQrphSources.tenantId, input.tenantId), eq(gumapayQrphSources.isActive, true)))
    .returning({ id: gumapayQrphSources.id, accountKey: gumapayQrphSources.accountKey });
  if (updated.length === 0) return false;
  await recordAuditEvent({
    tenantId: input.tenantId,
    actorId: input.userId,
    actorLabel: input.actorLabel ?? null,
    action: "gumapay.qrph_verified",
    entityType: "gumapay_qrph_source",
    entityId: input.id,
    details: { accountKey: updated[0]!.accountKey },
  });
  return true;
}

/** Stops using a code (buyers go back to the account number and the "put the order number" line). */
export async function removeQrphSource(input: { tenantId: string; id: string; userId: string | null; actorLabel?: string | null }): Promise<boolean> {
  const updated = await getDb()
    .update(gumapayQrphSources)
    .set({ isActive: false })
    .where(and(eq(gumapayQrphSources.id, input.id), eq(gumapayQrphSources.tenantId, input.tenantId), eq(gumapayQrphSources.isActive, true)))
    .returning({ id: gumapayQrphSources.id });
  if (updated.length === 0) return false;
  await recordAuditEvent({
    tenantId: input.tenantId,
    actorId: input.userId,
    actorLabel: input.actorLabel ?? null,
    action: "gumapay.qrph_removed",
    entityType: "gumapay_qrph_source",
    entityId: input.id,
  });
  return true;
}

/** Buyer payment method → the shop's receiving account it pays into. */
export function accountKeyForPaymentMethod(method: string): AccountKind | null {
  if (method === "gcash") return "gcash";
  if (method === "paymaya" || method === "maya") return "maya";
  if (method === "bank") return "bank";
  return null;
}

/**
 * The per-order "Scan to pay" QR string for a direct-transfer order, or null when the shop has no
 * verified code for that account. Never throws to the buyer's page.
 */
export async function getScanToPayPayload(input: { tenantId: string; paymentMethod: string; /** numeric(12,2) text, e.g. "1250.00" */ amountDue: string; orderNumber: string }): Promise<string | null> {
  const accountKey = accountKeyForPaymentMethod(input.paymentMethod);
  const amount = parseAmount(input.amountDue, "dot");
  if (!accountKey || !amount || amount.negative || amount.centavos <= 0) return null;
  const amountCentavos = amount.centavos;
  try {
    const [source] = await getDb()
      .select({ payload: gumapayQrphSources.payload })
      .from(gumapayQrphSources)
      .where(
        and(
          eq(gumapayQrphSources.tenantId, input.tenantId),
          eq(gumapayQrphSources.accountKey, accountKey),
          eq(gumapayQrphSources.isActive, true),
          isNotNull(gumapayQrphSources.verifiedAt)
        )
      )
      .limit(1);
    if (!source) return null;
    const parsed = parseQrph(source.payload);
    if (!parsed.ok) return null;
    return buildOrderQrph(parsed.qr, { amountCentavos, reference: input.orderNumber });
  } catch (error) {
    console.error("[gumapay] scan-to-pay QR failed", error instanceof Error ? error.message : error);
    return null;
  }
}

/** The ₱1.00 test code the seller pays once to prove an edited code works with their app. */
export function buildQrphTestPayload(payload: string): string | null {
  const parsed = parseQrph(payload);
  if (!parsed.ok) return null;
  return buildOrderQrph(parsed.qr, { amountCentavos: 100, reference: "GUMAPAY-TEST" });
}
