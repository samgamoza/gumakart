import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { MAX_BULK_CONFIRM, confirmFoundPayments } from "@/lib/gumapay";

const bodySchema = z.object({
  orderIds: z.array(z.string().uuid()).min(1).max(MAX_BULK_CONFIRM),
});

/**
 * Phase 36b: the seller confirms orders whose payment was found in a statement ("Confirm all" or one).
 * Each order goes through confirm_payment as the seller, one at a time, each audited.
 */
export async function POST(request: Request) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "orders.payments");
    const body = bodySchema.parse(await request.json());
    const results = await confirmFoundPayments({
      tenantId: session.tenantId,
      actorId: session.userId,
      actorLabel: session.email ?? null,
      orderIds: body.orderIds,
    });
    for (const r of results) {
      if (!r.ok) continue;
      await recordActivity(session, {
        action: "order.payment_confirmed",
        entityType: "order",
        entityId: r.orderId,
        summary: `Confirmed payment for ${r.orderNumber} (found in a statement)`,
      });
    }
    return NextResponse.json({ ok: true, results, confirmed: results.filter((r) => r.ok).length });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    console.error("[gumapay/matches/confirm]", error);
    return NextResponse.json({ ok: false, error: "Could not confirm payments." }, { status: 500 });
  }
}
