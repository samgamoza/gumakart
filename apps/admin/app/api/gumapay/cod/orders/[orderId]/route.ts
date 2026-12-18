import { NextResponse } from "next/server";
import { z } from "zod";
import { setCodCashReceived } from "@gumakart/db";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";

const bodySchema = z.object({ received: z.boolean() });

/**
 * Phase 36c: "Cash received" on a delivered COD order (own rider, walk-in), or taking the tick back.
 * Records that the cash reached the seller; the order itself doesn't change (it is already paid).
 */
export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "orders.payments");
    const { orderId } = await params;
    z.string().uuid().parse(orderId);
    const { received } = bodySchema.parse(await request.json());
    const result = await setCodCashReceived({ tenantId: session.tenantId, orderId, actorId: session.userId, actorLabel: session.email ?? null, received });
    if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: 409 });
    await recordActivity(session, {
      action: received ? "gumapay.cod_cash_received" : "gumapay.cod_cash_received_undone",
      entityType: "order",
      entityId: orderId,
      summary: received ? "Marked COD cash as received" : "Took back COD cash received",
    });
    return NextResponse.json({ ok: true, status: result.status });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    console.error("[gumapay/cod/orders POST]", error);
    return NextResponse.json({ ok: false, error: "Could not save this." }, { status: 500 });
  }
}
