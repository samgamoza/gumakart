import { NextResponse } from "next/server";
import { z } from "zod";
import { getReconciliationRun } from "@gumakart/db";
import { reconciliationCsv } from "@gumakart/gumapay";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { reconciliationCsvResponse } from "@/lib/gumapay";

/** Phase 36d: one saved reconciliation report, exactly as saved (`?format=csv` downloads it). */
export async function GET(request: Request, { params }: { params: Promise<{ runId: string }> }) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "reports.view");
    const { runId } = await params;
    if (!z.string().uuid().safeParse(runId).success) return NextResponse.json({ ok: false, error: "Report not found." }, { status: 404 });
    const saved = await getReconciliationRun(session.tenantId, runId);
    if (!saved) return NextResponse.json({ ok: false, error: "Report not found." }, { status: 404 });
    if (new URL(request.url).searchParams.get("format") === "csv") return reconciliationCsvResponse(reconciliationCsv(saved.report), saved.report.period);
    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[gumapay/reconciliation/runs/:id GET]", error);
    return NextResponse.json({ ok: false, error: "Could not load this report." }, { status: 500 });
  }
}
