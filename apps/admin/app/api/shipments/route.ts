import { NextResponse } from "next/server";
import { z } from "zod";
import { createStandaloneShipment, getShipmentForTenant, listShipmentsForTenant } from "@gumakart/db";
import { assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { registerShipments } from "@/lib/parcel-tracking";
import { shipmentErrorResponse, shipmentJson, waybillSchema } from "@/lib/shipment-api";

/** Parcels (order-linked and standalone). ?filter=exceptions → only the ones that need a look. */
export async function GET(request: Request) {
  try {
    const session = await requireTenantSession();
    const exceptionsOnly = new URL(request.url).searchParams.get("filter") === "exceptions";
    const list = await listShipmentsForTenant(session.tenantId, { exceptionsOnly });
    return NextResponse.json({ ok: true, shipments: list.map(shipmentJson) });
  } catch (error) {
    return shipmentErrorResponse(error, "shipments:list");
  }
}

const createSchema = waybillSchema.extend({ sellerReference: z.string().trim().max(120).optional() });

/** Quick shipment entry for a sale closed outside GumaKart checkout: reference + courier + waybill. */
export async function POST(request: Request) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "orders.fulfil");
    const body = createSchema.parse(await request.json());
    const { shipment, created } = await createStandaloneShipment({ tenantId: session.tenantId, ...body, createdBy: session.userId });
    if (created) {
      await registerShipments([shipment]);
      await recordActivity(session, {
        action: "shipment.created",
        entityType: "shipment",
        entityId: shipment.id,
        summary: `Added parcel ${shipment.courierName} ${shipment.trackingNumber}`,
      });
    }
    const fresh = await getShipmentForTenant(session.tenantId, shipment.id);
    return NextResponse.json({ ok: true, created, shipment: fresh ? shipmentJson(fresh) : null });
  } catch (error) {
    return shipmentErrorResponse(error, "shipments:create");
  }
}
