import { NextResponse } from "next/server";
import { getCodReport, shopUsesCod } from "@gumakart/db";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { parseReportRange } from "@/lib/report-range";

/**
 * Phase 36c: Reports → COD remittance, for parcels delivered in the chosen range (same presets as
 * Reports). `enabled: false` for shops that have never had a COD order, so they see no COD section.
 */
export async function GET(request: Request) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "reports.view");
    if (!(await shopUsesCod(session.tenantId))) return NextResponse.json({ ok: true, enabled: false });
    const range = parseReportRange(new URL(request.url).searchParams);
    const report = await getCodReport(session.tenantId, range);
    return NextResponse.json({ ok: true, enabled: true, label: range.label, report });
  } catch (error) {
    if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("[gumapay/cod GET]", error);
    return NextResponse.json({ ok: false, error: "Could not build the COD report." }, { status: 500 });
  }
}
