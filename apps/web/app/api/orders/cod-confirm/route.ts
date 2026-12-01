import { NextResponse } from "next/server";
import { z } from "zod";
import { confirmCodOrder, getOrderForTracking, getTenantIdBySlug } from "@gumakart/db";
import { clientIpFrom, rateLimit } from "@gumakart/services";

/**
 * COD follow-up: the buyer confirms their COD order with one tap on their order page.
 * Only the holder of the order link (secret access token) can confirm; idempotent.
 */
const schema = z.object({
  tenantSlug: z.string().min(1).max(80),
  orderNumber: z.string().min(1).max(40),
  accessToken: z.string().max(128),
});

export async function POST(request: Request) {
  try {
    const limited = await rateLimit(`cod-confirm:${clientIpFrom(request)}`, { limit: 10, windowSeconds: 60 });
    if (!limited.allowed) return NextResponse.json({ ok: false, error: "Too many attempts." }, { status: 429 });

    const body = schema.parse(await request.json());
    const order = await getOrderForTracking(body.tenantSlug, body.orderNumber, body.accessToken);
    if (!order) {
      return NextResponse.json({ ok: false, error: "Open this order from the link in your SMS, then try again." }, { status: 404 });
    }
    const tenantId = await getTenantIdBySlug(body.tenantSlug);
    if (!tenantId) return NextResponse.json({ ok: false, error: "Shop not found." }, { status: 404 });

    const r = await confirmCodOrder({ tenantId, orderId: order.orderId, by: "buyer" });
    if (!r.ok) return NextResponse.json({ ok: false, error: r.message }, { status: 400 });
    return NextResponse.json({ ok: true, changed: r.changed });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    console.error("[orders cod-confirm]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}
