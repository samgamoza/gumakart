import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ShipmentError,
  courierByCode,
  getDeliveryForOrder,
  getOrderForDeliveryBooking,
  isPlausibleWaybill,
  normalizeWaybill,
  preparedTrackingReply,
  saveOrderShipment,
  upsertManualDeliveryForOrder,
  type SellerShipment,
} from "@gumakart/db";
import { ApiAuthError } from "@/lib/api-auth";
import { publicTrackingUrl, registerShipments } from "@/lib/parcel-tracking";

/** Seller JSON for a parcel: adds the public link and a ready-to-paste reply. */
export function shipmentJson(s: SellerShipment) {
  const link = publicTrackingUrl(s.publicToken);
  return {
    ...s,
    trackingUrl: link,
    reply: preparedTrackingReply({
      courierName: s.courierName,
      trackingNumber: s.trackingNumber,
      status: s.deliveryStatus,
      exception: s.exception?.kind ?? null,
      link,
    }),
  };
}

export const waybillSchema = z.object({
  courierCode: z.string().trim().min(1).max(20),
  trackingNumber: z.string().trim().min(1).max(80),
});

export function shipmentErrorResponse(error: unknown, label: string) {
  if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  if (error instanceof ShipmentError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  if (error instanceof z.ZodError) return NextResponse.json({ ok: false, error: error.errors[0]?.message ?? "Invalid request." }, { status: 400 });
  console.error(`[${label}]`, error);
  return NextResponse.json({ ok: false, error: "Something went wrong. Try again." }, { status: 500 });
}

/**
 * Attach (or correct) an order's courier waybill: keeps the order's delivery row in step (buyer order
 * page, "shipped" SMS, To ship → Shipping), then saves the parcel and starts tracking.
 * `deliveryId` given = the caller already saved the delivery row (assign-rider).
 */
export async function attachWaybillToOrder(input: {
  tenantId: string;
  userId: string;
  orderId: string;
  courierCode: string;
  trackingNumber: string;
  deliveryId?: string;
}) {
  const courier = courierByCode(input.courierCode);
  if (!courier) throw new ShipmentError("Choose a courier.");
  const waybill = normalizeWaybill(input.trackingNumber);
  if (!isPlausibleWaybill(waybill)) throw new ShipmentError("Enter the waybill / tracking number (6–40 letters or numbers).");

  let deliveryId = input.deliveryId;
  if (!deliveryId) {
    const order = await getOrderForDeliveryBooking(input.tenantId, input.orderId);
    if (!order) throw new ShipmentError("Order not found.", 404);
    if (order.deliveryType !== "delivery") throw new ShipmentError("This is a pickup order — no courier needed.");
    if (order.facts.orderState === "cancelled") throw new ShipmentError("This order is cancelled.");
    const current = await getDeliveryForOrder(order.orderId);
    if (current && current.provider !== "manual") {
      throw new ShipmentError("This order is booked through a delivery partner; its tracking comes from them.");
    }
    // A first booking follows the same rule as Assign rider (e.g. confirm payment first). Correcting the
    // waybill on an order that already has its own courier is always allowed.
    if (!current && order.bookingBlockedReason) throw new ShipmentError(order.bookingBlockedReason);
    const delivery = await upsertManualDeliveryForOrder({
      orderId: order.orderId,
      courierLabel: courier.name,
      courierName: courier.name,
      trackingNumber: waybill,
      driverName: null,
      driverPhone: null,
    });
    deliveryId = delivery.deliveryId;
  }
  const saved = await saveOrderShipment({ tenantId: input.tenantId, orderId: input.orderId, deliveryId, courierCode: courier.code, trackingNumber: waybill, createdBy: input.userId });
  if (saved.created) await registerShipments([saved.shipment]);
  return saved;
}
