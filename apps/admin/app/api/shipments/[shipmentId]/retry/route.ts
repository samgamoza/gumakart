import { NextResponse } from "next/server";
import { z } from "zod";
import { getShipmentForTenant, retryShipmentRegistration } from "@gumakart/db";
import { assertCan, requireTenantSession } from "@/lib/api-auth";
import { registerShipments } from "@/lib/parcel-tracking";
import { shipmentErrorResponse, shipmentJson } from "@/lib/shipment-api";

/** Retry a failed tracking registration. Same parcel and link; "already registered" counts as success. */
export async function POST(_request: Request, { params }: { params: Promise<{ shipmentId: string }> }) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "orders.fulfil");
    const { shipmentId } = await params;
    z.string().uuid().parse(shipmentId);
    const row = await retryShipmentRegistration(session.tenantId, shipmentId);
    await registerShipments([row]);
    const fresh = await getShipmentForTenant(session.tenantId, shipmentId);
    return NextResponse.json({ ok: true, shipment: fresh ? shipmentJson(fresh) : null });
  } catch (error) {
    return shipmentErrorResponse(error, "shipments:retry");
  }
}
