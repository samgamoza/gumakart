import { NextResponse } from "next/server";
import { shipmentJson } from "@/lib/shipment-api";
import { listOrdersForTenant } from "@gumakart/db";
import { ApiAuthError, requireTenantSession } from "@/lib/api-auth";

export async function GET() {
  try {
    const session = await requireTenantSession();
    const orders = await listOrdersForTenant(session.tenantId);
    // Parcel tracking: add the public link and a ready reply to each order's parcel.
    return NextResponse.json({ ok: true, orders: orders.map((o) => ({ ...o, shipment: o.shipment ? shipmentJson(o.shipment) : null })) });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error("[orders GET]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}
