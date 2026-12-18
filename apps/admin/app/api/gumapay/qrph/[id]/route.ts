import { NextResponse } from "next/server";
import { z } from "zod";
import { removeQrphSource, verifyQrphSource } from "@gumakart/db";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";

const bodySchema = z.object({
  action: z.enum(["verify", "remove"]),
  /** For verify: the seller ticked both test results. */
  amountWasFilledIn: z.boolean().optional(),
  moneyArrived: z.boolean().optional(),
});

/** Phase 36e: turn a tested Scan-to-pay code on for buyers, or stop using it. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "settings.payments");
    const { id } = await params;
    z.string().uuid().parse(id);
    const body = bodySchema.parse(await request.json());

    if (body.action === "verify") {
      if (body.amountWasFilledIn !== true || body.moneyArrived !== true) {
        return NextResponse.json({ ok: false, error: "Turn it on only when the ₱1.00 showed up filled in and the money reached your account." }, { status: 400 });
      }
      const ok = await verifyQrphSource({ tenantId: session.tenantId, id, userId: session.userId, actorLabel: session.email });
      if (!ok) return NextResponse.json({ ok: false, error: "QR code not found." }, { status: 404 });
      await recordActivity(session, { action: "gumapay.qrph_verified", entityType: "gumapay_qrph_source", entityId: id, summary: "Turned on Scan to pay for buyers" });
      return NextResponse.json({ ok: true });
    }

    const ok = await removeQrphSource({ tenantId: session.tenantId, id, userId: session.userId, actorLabel: session.email });
    if (!ok) return NextResponse.json({ ok: false, error: "QR code not found." }, { status: 404 });
    await recordActivity(session, { action: "gumapay.qrph_removed", entityType: "gumapay_qrph_source", entityId: id, summary: "Stopped using a Scan-to-pay QR" });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    if (error instanceof z.ZodError) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    console.error("[gumapay/qrph PATCH]", error);
    return NextResponse.json({ ok: false, error: "Could not update this QR code." }, { status: 500 });
  }
}
