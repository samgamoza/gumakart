import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteStatementImport } from "@gumakart/db";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";

/** Phase 36a: delete one imported statement and its saved lines (refused once a line is matched). */
export async function DELETE(_request: Request, { params }: { params: Promise<{ importId: string }> }) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "settings.payments");
    const { importId } = await params;
    z.string().uuid().parse(importId);

    const result = await deleteStatementImport({
      tenantId: session.tenantId,
      importId,
      userId: session.userId,
      actorLabel: session.email ?? null,
    });
    if (!result.ok) {
      const error =
        result.reason === "has_matches"
          ? "Some payments in this statement are already linked to orders, so it can't be deleted."
          : "Statement not found.";
      return NextResponse.json({ ok: false, error }, { status: result.reason === "has_matches" ? 409 : 404 });
    }
    await recordActivity(session, {
      action: "gumapay.statement_deleted",
      entityType: "gumapay_statement_import",
      entityId: importId,
      summary: `Deleted an imported statement (${result.linesDeleted} lines)`,
    });
    return NextResponse.json({ ok: true, linesDeleted: result.linesDeleted });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    }
    console.error("[gumapay/statements DELETE]", error);
    return NextResponse.json({ ok: false, error: "Could not delete this statement." }, { status: 500 });
  }
}
