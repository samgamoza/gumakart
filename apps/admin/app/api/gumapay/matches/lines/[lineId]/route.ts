import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { decideStatementLine } from "@/lib/gumapay";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("link"), orderId: z.string().uuid() }),
  z.object({ action: z.literal("ignore") }),
  z.object({ action: z.literal("undo") }),
]);

const SUMMARY = {
  link: "Linked a statement payment to an order",
  ignore: "Marked a statement line as not an order payment",
  undo: "Undid a decision on a statement payment",
} as const;

/** Phase 36b: Link to order… / Not an order payment / Undo, for one statement line. */
export async function PATCH(request: Request, { params }: { params: Promise<{ lineId: string }> }) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "orders.payments");
    const { lineId } = await params;
    z.string().uuid().parse(lineId);
    const decision = bodySchema.parse(await request.json());
    const outcome = await decideStatementLine({
      tenantId: session.tenantId,
      actorId: session.userId,
      actorLabel: session.email ?? null,
      lineId,
      decision,
    });
    if (!outcome.ok) return NextResponse.json({ ok: false, error: outcome.error }, { status: 400 });
    await recordActivity(session, {
      action: `gumapay.line_${decision.action}`,
      entityType: "gumapay_transaction",
      entityId: lineId,
      summary: SUMMARY[decision.action],
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    console.error("[gumapay/matches/lines PATCH]", error);
    return NextResponse.json({ ok: false, error: "Could not save that." }, { status: 500 });
  }
}
