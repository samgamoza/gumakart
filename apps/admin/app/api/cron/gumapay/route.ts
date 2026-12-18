import { NextResponse } from "next/server";
import { runCodReconciliationForAllShops, runPaymentMatchingForAllShops, withCronLock } from "@gumakart/db";
import { isCronAuthorized } from "@/lib/cron-auth";

/**
 * Phase 36b: match imported statement lines to orders, every 5 minutes. Writes proposals only: the
 * seller confirms each payment (docs/PHASE-36-GUMAPAY-SPEC.md, decision B).
 * Phase 36c: in the same run, track delivered COD parcels against courier remittances (expected →
 * remitted / short / overdue). Never changes an order: delivered COD stays paid (decision D3).
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  try {
    const [matching, cod] = await Promise.all([
      withCronLock("gumapay-matching", () => runPaymentMatchingForAllShops(), 600),
      withCronLock("gumapay-cod", () => runCodReconciliationForAllShops(), 600),
    ]);
    return NextResponse.json({
      ok: true,
      matching: matching ?? { skipped: "another run is still going" },
      cod: cod ?? { skipped: "another run is still going" },
    });
  } catch (error) {
    console.error("[cron gumapay]", error);
    return NextResponse.json({ ok: false, error: "GumaPay run failed." }, { status: 500 });
  }
}
