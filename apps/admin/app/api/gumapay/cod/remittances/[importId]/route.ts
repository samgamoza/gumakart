import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteCodRemittanceImport } from "@gumakart/db";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";

/** Phase 36c: delete one uploaded remittance report; the parcels it covered go back to expected or overdue. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ importId: string }> }) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "settings.payments");
    const { importId } = await params;
    z.string().uuid().parse(importId);
    const result = await deleteCodRemittanceImport({ tenantId: session.tenantId, importId, userId: session.userId, actorLabel: session.email ?? null });
    if (!result.ok) return NextResponse.json({ ok: false, error: "Remittance report not found." }, { status: 404 });
    await recordActivity(session, {
      action: "gumapay.cod_remittance_deleted",
      entityType: "gumapay_statement_import",
      entityId: importId,
      summary: `Deleted a COD remittance report (${result.linesDeleted} parcels)`,
    });
    return NextResponse.json({ ok: true, linesDeleted: result.linesDeleted });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    console.error("[gumapay/cod/remittances DELETE]", error);
    return NextResponse.json({ ok: false, error: "Could not delete this report." }, { status: 500 });
  }
}
