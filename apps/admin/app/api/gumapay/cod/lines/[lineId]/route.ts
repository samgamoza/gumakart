import { NextResponse } from "next/server";
import { z } from "zod";
import { dismissCodLine } from "@gumakart/db";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";

const bodySchema = z.object({ action: z.literal("dismiss") });

/** Phase 36c: take a remittance line out of the review list (not this shop's parcel, or already sorted). */
export async function PATCH(request: Request, { params }: { params: Promise<{ lineId: string }> }) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "orders.payments");
    const { lineId } = await params;
    z.string().uuid().parse(lineId);
    bodySchema.parse(await request.json());
    const done = await dismissCodLine({ tenantId: session.tenantId, lineId, actorId: session.userId, actorLabel: session.email ?? null });
    if (!done) return NextResponse.json({ ok: false, error: "This line isn't waiting for review." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    console.error("[gumapay/cod/lines PATCH]", error);
    return NextResponse.json({ ok: false, error: "Could not save this." }, { status: 500 });
  }
}
