import { NextResponse } from "next/server";
import { withCronLock } from "@gumakart/db";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runAutoDispatch } from "@/lib/auto-dispatch";

/**
 * GUMA OS auto-dispatch, every 2 minutes: ready delivery orders get a rider booked by GumaKart
 * (BayanGo first, Lalamove / Grab as backups), and BayanGo bookings with no rider after 10 minutes
 * move to a backup. Does nothing until a courier app is connected. See lib/auto-dispatch.ts.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await withCronLock("auto-dispatch", () => runAutoDispatch({ deadlineMs: 40_000 }), 120);
    if (!result) return NextResponse.json({ ok: true, skipped: "another run is still going" });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron auto-dispatch]", error);
    return NextResponse.json({ ok: false, error: "Auto-dispatch run failed." }, { status: 500 });
  }
}
