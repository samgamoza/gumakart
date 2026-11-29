import { NextResponse } from "next/server";
import { z } from "zod";
import { correctStandaloneShipment, getShipmentForTenant } from "@gumakart/db";
import { assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { registerShipments } from "@/lib/parcel-tracking";
import { shipmentErrorResponse, shipmentJson, waybillSchema } from "@/lib/shipment-api";

/** One parcel with its scan timeline (this shop's only). */
export async function GET(_request: Request, { params }: { params: Promise<{ shipmentId: string }> }) {
  try {
    const session = await requireTenantSession();
    const { shipmentId } = await params;
    z.string().uuid().parse(shipmentId);
    const s = await getShipmentForTenant(session.tenantId, shipmentId);
    if (!s) return NextResponse.json({ ok: false, error: "Parcel not found." }, { status: 404 });
    return NextResponse.json({ ok: true, shipment: shipmentJson(s), events: s.events });
  } catch (error) {
    return shipmentErrorResponse(error, "shipments:get");
  }
}

const patchSchema = waybillSchema.extend({ sellerReference: z.string().trim().max(120).optional() });

/** Correct a standalone parcel's courier / waybill (a new parcel replaces it; old events can't leak in). */
export async function PATCH(request: Request, { params }: { params: Promise<{ shipmentId: string }> }) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "orders.fulfil");
    const { shipmentId } = await params;
    z.string().uuid().parse(shipmentId);
    const body = patchSchema.parse(await request.json());
    const { shipment, replacedId } = await correctStandaloneShipment({ tenantId: session.tenantId, shipmentId, ...body, createdBy: session.userId });
    if (replacedId) {
      await registerShipments([shipment]);
      await recordActivity(session, {
        action: "shipment.corrected",
        entityType: "shipment",
        entityId: shipment.id,
        summary: `Corrected parcel to ${shipment.courierName} ${shipment.trackingNumber}`,
      });
    }
    const fresh = await getShipmentForTenant(session.tenantId, shipment.id);
    return NextResponse.json({ ok: true, shipment: fresh ? shipmentJson(fresh) : null });
  } catch (error) {
    return shipmentErrorResponse(error, "shipments:patch");
  }
}
