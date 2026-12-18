import { NextResponse } from "next/server";
import { ApiAuthError, assertCan, requireTenantSession } from "@/lib/api-auth";
import { getPaymentReview } from "@/lib/gumapay";

/**
 * Phase 36b: payments found in the shop's statements — ready to confirm, partial, to check, unmatched.
 * Owner and manager (`orders.payments`), like Confirm payment.
 */
export async function GET() {
  try {
    const session = await requireTenantSession();
    assertCan(session, "orders.payments");
    const review = await getPaymentReview(session.tenantId);
    return NextResponse.json({ ok: true, ...review });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error("[gumapay/matches GET]", error);
    return NextResponse.json({ ok: false, error: "Could not load statement payments." }, { status: 500 });
  }
}
