import { NextResponse } from "next/server";
import { z } from "zod";
import { ReconciliationTooLargeError, listReconciliationRuns, saveReconciliationRun } from "@gumakart/db";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { readReconciliationQuery } from "@/lib/gumapay";

const bodySchema = z.object({
  preset: z.string().max(20).optional(),
  from: z.string().max(10).optional(),
  to: z.string().max(10).optional(),
  account: z.string().max(10).optional(),
  location: z.string().max(40).optional(),
});

/** Phase 36d: saved reconciliation reports (newest first). */
export async function GET() {
  try {
    const session = await requireTenantSession();
    assertCan(session, "reports.view");
    return NextResponse.json({ ok: true, runs: await listReconciliationRuns(session.tenantId) });
  } catch (error) {
    if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[gumapay/reconciliation/runs GET]", error);
    return NextResponse.json({ ok: false, error: "Could not load saved reports." }, { status: 500 });
  }
}

/** Saves the report as it is now; the copy never changes afterwards. */
export async function POST(request: Request) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "reports.view");
    const body = bodySchema.parse(await request.json());
    const params = new URLSearchParams(Object.entries(body).filter((e): e is [string, string] => typeof e[1] === "string"));
    const query = await readReconciliationQuery(session.tenantId, params);
    if (!query.ok) return NextResponse.json({ ok: false, error: query.error }, { status: 400 });
    const { run } = await saveReconciliationRun({
      tenantId: session.tenantId,
      actorId: session.userId,
      actorLabel: session.email ?? null,
      range: query.range,
      filter: query.filter,
    });
    await recordActivity(session, { action: "gumapay.reconciliation_saved", entityType: "report", entityId: run.id, summary: `Saved payment reconciliation (${run.periodLabel})` });
    return NextResponse.json({ ok: true, run });
  } catch (error) {
    if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    if (error instanceof ReconciliationTooLargeError) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    if (error instanceof z.ZodError) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
    console.error("[gumapay/reconciliation/runs POST]", error);
    return NextResponse.json({ ok: false, error: "Could not save the report." }, { status: 500 });
  }
}
