import { NextResponse } from "next/server";
import { formatPeso } from "@gumakart/gumapay";
import { listShopsWithCodProblems, withCronLock } from "@gumakart/db";
import { isCronAuthorized } from "@/lib/cron-auth";
import { notifySeller } from "@/lib/social-automation";

/** ISO week (UTC) as "2026-W51": the lock name and push tag, so a repeat run in the same week replaces the alert instead of stacking. */
function isoWeek(now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/**
 * Phase 36c: once a week (Monday 09:10 Manila), one app notification to each shop with overdue or short
 * COD parcels. No SMS. Reads only; nothing about any order changes.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const week = isoWeek(new Date());
  try {
    const result = await withCronLock(`gumapay-cod-alerts:${week}`, async () => {
      const shops = await listShopsWithCodProblems();
      for (const s of shops) {
        const parts = [
          s.overdue > 0 ? `${s.overdue} parcel${s.overdue === 1 ? "" : "s"} not remitted yet` : null,
          s.short > 0 ? `${formatPeso(s.shortCentavos)} short on ${s.short} parcel${s.short === 1 ? "" : "s"}` : null,
        ].filter(Boolean);
        await notifySeller(s.tenantId, {
          title: "Check your COD remittances",
          body: `${parts.join(" · ")}. See Reports → COD remittance.`,
          url: "/reports#cod-remittance",
          tag: `cod-remittance-${week}`,
        });
      }
      return { shops: shops.length };
    }, 7 * 24 * 3600);
    if (!result) return NextResponse.json({ ok: true, skipped: "already sent this week" });
    return NextResponse.json({ ok: true, week, ...result });
  } catch (error) {
    console.error("[cron gumapay-cod-alerts]", error);
    return NextResponse.json({ ok: false, error: "COD alerts failed." }, { status: 500 });
  }
}
