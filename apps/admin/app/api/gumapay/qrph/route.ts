import { NextResponse } from "next/server";
import { z } from "zod";
import { QRPH_PROBLEM_TEXT, type QrphProblem } from "@gumakart/gumapay";
import { buildQrphTestPayload, listGumapayReceivingAccounts, listQrphSources, saveQrphSource } from "@gumakart/db";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";

/**
 * Phase 36e: GumaPay "Scan to pay". Owner only (`settings.payments`).
 * GET: receiving accounts, saved codes, and each code's ₱1 test QR. POST: save a scanned code.
 */
export async function GET() {
  try {
    const session = await requireTenantSession();
    assertCan(session, "settings.payments");
    const [accounts, sources] = await Promise.all([listGumapayReceivingAccounts(session.tenantId), listQrphSources(session.tenantId)]);
    return NextResponse.json({
      ok: true,
      accounts,
      sources: sources.map((s) => ({
        id: s.id,
        accountKey: s.accountKey,
        merchantName: s.merchantName,
        kind: s.kind,
        verifiedAt: s.verifiedAt,
        createdAt: s.createdAt,
        testPayload: s.verifiedAt ? null : buildQrphTestPayload(s.payload),
      })),
    });
  } catch (error) {
    if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[gumapay/qrph GET]", error);
    return NextResponse.json({ ok: false, error: "Could not load Scan to pay." }, { status: 500 });
  }
}

const bodySchema = z.object({
  accountKey: z.enum(["gcash", "maya", "bank"]),
  payload: z.string().trim().min(10).max(512),
});

export async function POST(request: Request) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "settings.payments");
    const body = bodySchema.parse(await request.json());
    const accounts = await listGumapayReceivingAccounts(session.tenantId);
    if (!accounts.some((a) => a.key === body.accountKey)) {
      return NextResponse.json({ ok: false, error: "Add this account's number in Payments settings first." }, { status: 400 });
    }
    const result = await saveQrphSource({ tenantId: session.tenantId, userId: session.userId, actorLabel: session.email, accountKey: body.accountKey, payload: body.payload });
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: QRPH_PROBLEM_TEXT[result.problem as QrphProblem] ?? "That isn't a QR Ph code." }, { status: 400 });
    }
    await recordActivity(session, {
      action: "gumapay.qrph_saved",
      entityType: "gumapay_qrph_source",
      entityId: result.source.id,
      summary: `Saved a Scan-to-pay QR for ${body.accountKey} (not live until tested)`,
    });
    return NextResponse.json({ ok: true, id: result.source.id, testPayload: buildQrphTestPayload(result.source.payload) });
  } catch (error) {
    if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    if (error instanceof z.ZodError) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    console.error("[gumapay/qrph POST]", error);
    return NextResponse.json({ ok: false, error: "Could not save this QR code." }, { status: 500 });
  }
}
