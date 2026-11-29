import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ShipmentError,
  courierFromLabel,
  getOrderForDeliveryBooking,
  upsertManualDeliveryForOrder,
} from "@gumakart/db";
import { attachWaybillToOrder } from "@/lib/shipment-api";
import { createLogger } from "@gumakart/services";
import { ApiAuthError, requireTenantSession } from "@/lib/api-auth";

const log = createLogger("orders:assign-rider");

/** Phase 24 + parcel tracking: couriers that give a waybill instead of a rider (names, plus older labels). */
function isParcelCourier(label: string | undefined): boolean {
  return Boolean(courierFromLabel(label));
}

const bodySchema = z
  .object({
  driverName: z.string().trim().max(120).optional().or(z.literal("")).transform((v) => v || undefined),
  driverPhone: z.string().trim().max(32).optional().or(z.literal("")).transform((v) => v || undefined),
  trackingNumber: z
    .string()
    .trim()
    .max(64)
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v.replace(/\s+/g, "").toUpperCase() : undefined)),
  driverPlateNumber: z.string().trim().max(32).optional(),
  trackingUrl: z
    .string()
    .trim()
    .url()
    .max(500)
    .optional()
    .or(z.literal(""))
    .transform((v) => (v ? v : undefined)),
  courierLabel: z.string().trim().max(64).optional(),
  })
  .superRefine((b, ctx) => {
    const parcel = isParcelCourier(b.courierLabel);
    if (parcel) {
      if (!b.trackingNumber || b.trackingNumber.length < 6) ctx.addIssue({ code: "custom", message: "Enter the waybill / tracking number." });
    } else {
      if (!b.driverName || b.driverName.length < 2) ctx.addIssue({ code: "custom", message: "Enter the rider's name." });
      if (!b.driverPhone || b.driverPhone.length < 7) ctx.addIssue({ code: "custom", message: "Enter the rider's phone." });
    }
  });

/**
 * Manual / offline courier (Angkas, Move It, own rider, meetup).
 * Creates or updates the deliveries row without calling a partner API.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const session = await requireTenantSession();
    const { orderId } = await params;
    z.string().uuid().parse(orderId);
    const body = bodySchema.parse(await request.json());

    const order = await getOrderForDeliveryBooking(session.tenantId, orderId);
    if (!order) {
      return NextResponse.json({ ok: false, error: "Order not found." }, { status: 404 });
    }
    if (order.deliveryType !== "delivery") {
      return NextResponse.json(
        { ok: false, error: "This is a pickup order — no rider needed." },
        { status: 400 }
      );
    }
    // Same rule as booking, but the rider's details can still be edited while delivering.
    const updatingRider =
      order.facts.orderState === "open" &&
      ["booked", "picked_up", "out_for_delivery"].includes(order.facts.fulfillmentState);
    if (order.bookingBlockedReason && !updatingRider) {
      return NextResponse.json({ ok: false, error: order.bookingBlockedReason }, { status: 400 });
    }

    const parcelCourier = body.trackingNumber ? courierFromLabel(body.courierLabel) : null;
    const delivery = await upsertManualDeliveryForOrder({
      orderId: order.orderId,
      driverName: body.driverName,
      driverPhone: body.driverPhone,
      driverPlateNumber: body.driverPlateNumber,
      trackingUrl: body.trackingUrl,
      courierLabel: body.courierLabel,
      ...(body.trackingNumber ? { courierName: parcelCourier?.name ?? body.courierLabel ?? null, trackingNumber: body.trackingNumber } : {}),
    });

    // Parcel tracking: a courier waybill becomes a tracked parcel (same waybill again = same parcel).
    let shipmentId: string | null = null;
    let trackingWarning: string | null = null;
    if (parcelCourier && body.trackingNumber) {
      try {
        const saved = await attachWaybillToOrder({
          tenantId: session.tenantId,
          userId: session.userId,
          orderId: order.orderId,
          courierCode: parcelCourier.code,
          trackingNumber: body.trackingNumber,
          deliveryId: delivery.deliveryId,
        });
        shipmentId = saved.shipment.id;
      } catch (error) {
        if (!(error instanceof ShipmentError)) log.error("Parcel tracking save failed", error);
        trackingWarning = `Courier saved, but the tracking link couldn't be set up: ${
          error instanceof ShipmentError ? error.message : "please try Add courier waybill on the order."
        }`;
      }
    }

    return NextResponse.json({
      ok: true,
      delivery: {
        provider: "manual",
        providerOrderId: delivery.providerOrderId,
        status: delivery.status,
        driverName: body.driverName,
        driverPhone: body.driverPhone,
        trackingUrl: body.trackingUrl ?? null,
        trackingNumber: body.trackingNumber ?? null,
      },
      shipmentId,
      trackingWarning,
    });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { ok: false, error: error.errors[0]?.message ?? "Invalid request." },
        { status: 400 }
      );
    }
    log.error("Manual rider assign failed", error);
    return NextResponse.json(
      { ok: false, error: "Could not save rider details." },
      { status: 500 }
    );
  }
}
