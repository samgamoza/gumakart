import { NextResponse } from "next/server";
import { z } from "zod";
import { OrderError, applyOrderAction, confirmCodOrder, markCodUnreachable, orderBucketOf, orderNumberFor } from "@gumakart/db";
import { ApiAuthError, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";

/**
 * COD follow-up: the seller's "Confirm COD" queue actions (docs/COD-FOLLOW-UP.md).
 *  - confirm: the buyer confirmed by call/text → the order moves to To pack.
 *  - unreachable: couldn't reach the buyer → stays in the queue, attempt counted.
 *  - confirm_and_pack: confirm, then mark packed, in one tap.
 * Packing and confirming are staff work (cancelling an unconfirmed order goes through PATCH cancel).
 */
const schema = z.object({ action: z.enum(["confirm", "unreachable", "confirm_and_pack"]) });

export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const session = await requireTenantSession();
    const { orderId } = await params;
    z.string().uuid().parse(orderId);
    const { action } = schema.parse(await request.json());
    const orderNumber = (await orderNumberFor(session.tenantId, orderId)) ?? "an order";

    if (action === "unreachable") {
      const r = await markCodUnreachable({ tenantId: session.tenantId, orderId, actorId: session.userId });
      if (!r.ok) return NextResponse.json({ ok: false, error: r.message }, { status: r.reason === "not_found" ? 404 : 400 });
      if (r.changed) {
        await recordActivity(session, { action: "order.cod_unreachable", entityType: "order", entityId: orderId, summary: `Couldn't reach the buyer of ${orderNumber} (attempt ${r.attempts})` });
      }
      return NextResponse.json({ ok: true, codConfirmation: r.codConfirmation, codAttempts: r.attempts, bucket: "cod_check" });
    }

    const r = await confirmCodOrder({ tenantId: session.tenantId, orderId, by: "seller", actorId: session.userId });
    if (!r.ok) return NextResponse.json({ ok: false, error: r.message }, { status: r.reason === "not_found" ? 404 : 400 });
    if (r.changed) {
      await recordActivity(session, { action: "order.cod_confirmed", entityType: "order", entityId: orderId, summary: `Confirmed the COD order ${orderNumber} with the buyer` });
    }
    if (action === "confirm") return NextResponse.json({ ok: true, codConfirmation: "confirmed", bucket: "to_pack" });

    const packed = await applyOrderAction({ orderId, tenantId: session.tenantId, action: { type: "mark_ready" }, source: "seller", actorId: session.userId });
    if (packed.changed) {
      await recordActivity(session, { action: "order.mark_ready", entityType: "order", entityId: orderId, summary: `Marked packed ${orderNumber}` });
    }
    return NextResponse.json({
      ok: true,
      codConfirmation: "confirmed",
      orderState: packed.after.orderState,
      paymentState: packed.after.paymentState,
      fulfillmentState: packed.after.fulfillmentState,
      bucket: orderBucketOf(packed.after),
    });
  } catch (error) {
    if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    if (error instanceof OrderError) return NextResponse.json({ ok: false, error: error.message }, { status: error.code === "ORDER_NOT_FOUND" ? 404 : 400 });
    if (error instanceof z.ZodError) return NextResponse.json({ ok: false, error: error.errors[0]?.message ?? "Invalid request." }, { status: 400 });
    console.error("[orders cod POST]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}
