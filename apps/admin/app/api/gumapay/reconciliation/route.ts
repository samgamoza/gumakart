import { NextResponse } from "next/server";
import { ReconciliationTooLargeError, buildShopReconciliation, listReconciliationBranches, shopUsesReconciliation } from "@gumakart/db";
import { reconciliationCsv } from "@gumakart/gumapay";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { readReconciliationQuery, reconciliationCsvResponse } from "@/lib/gumapay";

/**
 * Phase 36d: Reports → Payment reconciliation for a period, account and branch (`?format=csv` downloads
 * it). Read-only. `enabled: false` for shops with no e-wallet, bank or COD orders.
 */
export async function GET(request: Request) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "reports.view");
    const params = new URL(request.url).searchParams;
    if (!(await shopUsesReconciliation(session.tenantId))) return NextResponse.json({ ok: true, enabled: false });
    const query = await readReconciliationQuery(session.tenantId, params);
    if (!query.ok) return NextResponse.json({ ok: false, error: query.error }, { status: 400 });
    const report = await buildShopReconciliation(session.tenantId, query.range, query.filter);
    if (params.get("format") === "csv") {
      await recordActivity(session, { action: "reports.exported", entityType: "report", entityId: "payment_reconciliation", summary: `Exported payment reconciliation (${query.range.label})` });
      return reconciliationCsvResponse(reconciliationCsv(report), report.period);
    }
    const branches = await listReconciliationBranches(session.tenantId);
    return NextResponse.json({ ok: true, enabled: true, label: query.range.label, branches, report });
  } catch (error) {
    if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    if (error instanceof ReconciliationTooLargeError) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    console.error("[gumapay/reconciliation GET]", error);
    return NextResponse.json({ ok: false, error: "Could not build the reconciliation report." }, { status: 500 });
  }
}
