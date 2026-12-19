import { NextResponse } from "next/server";
import { getLowStockSummary, getSellerToday } from "@gumakart/db";
import { can } from "@gumakart/db/staff-permissions";
import { ApiAuthError, requireTenantSession } from "@/lib/api-auth";
import { storefrontBaseUrl } from "@/lib/utils";

export async function GET() {
  try {
    const session = await requireTenantSession({ allowSuspended: true });
    const [today, lowStock] = await Promise.all([
      getSellerToday(session.tenantId, {
        emailVerified: Boolean(session.emailVerified || session.phoneVerified),
        statementPayments: can(session.shopRole, "orders.payments"),
      }),
      getLowStockSummary(session.tenantId).catch((error) => {
        console.error("[dashboard/today] low stock", error);
        return null;
      }),
    ]);
    if (!today) return NextResponse.json({ ok: false, error: "Shop not found." }, { status: 404 });
    return NextResponse.json({
      ok: true,
      today,
      lowStock,
      urls: { linkBase: `${storefrontBaseUrl}/c/`, storefront: `${storefrontBaseUrl}/${today.shop.slug}` },
    });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    console.error("[dashboard/today]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}
