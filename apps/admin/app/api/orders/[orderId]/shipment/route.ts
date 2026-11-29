import { NextResponse } from "next/server";
import { z } from "zod";
import { getShipmentForTenant } from "@gumakart/db";
import { assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { attachWaybillToOrder, shipmentErrorResponse, shipmentJson, waybillSchema } from "@/lib/shipment-api";

/**
 * Add or correct the courier + waybill on an order this shop owns. Saving the same waybill again returns
 * the same parcel; a different one replaces it (late events for the old waybill are ignored).
 */
export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "orders.fulfil");
    const { orderId } = await params;
    z.string().uuid().parse(orderId);
    const body = waybillSchema.parse(await request.json());
    const { shipment, created, replacedId } = await attachWaybillToOrder({ tenantId: session.tenantId, userId: session.userId, orderId, ...body });
    if (created) {
      await recordActivity(session, {
        action: replacedId ? "shipment.corrected" : "shipment.created",
        entityType: "order",
        entityId: orderId,
        summary: `${replacedId ? "Corrected waybill to" : "Added waybill"} ${shipment.courierName} ${shipment.trackingNumber}`,
      });
    }
    const fresh = await getShipmentForTenant(session.tenantId, shipment.id);
    return NextResponse.json({ ok: true, created, shipment: fresh ? shipmentJson(fresh) : null });
  } catch (error) {
    return shipmentErrorResponse(error, "orders:shipment");
  }
}
