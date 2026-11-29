import { NextResponse } from "next/server";
import { withCronLock } from "@gumakart/db";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runPaymentChecks } from "@/lib/payment-checks";

/** Phase 35a: read queued payment screenshots and compare them with their orders. Every minute. Never confirms a payment. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  try {
    const result = await withCronLock("payment-checks", () => runPaymentChecks(), 120);
    if (!result) return NextResponse.json({ ok: true, skipped: "another run is still going" });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron payment-checks]", error);
    return NextResponse.json({ ok: false, error: "Payment checks failed." }, { status: 500 });
  }
}
