import { NextResponse } from "next/server";
import { withCronLock } from "@gumakart/db";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runTrackingJobs } from "@/lib/parcel-tracking";

/** Parcel tracking: register pending waybills (with backoff), refresh moving parcels every 12 h, stop replaced ones. Every 5 minutes. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  try {
    const result = await withCronLock("tracking", () => runTrackingJobs(), 240);
    if (!result) return NextResponse.json({ ok: true, skipped: "another run is still going" });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron tracking]", error);
    return NextResponse.json({ ok: false, error: "Tracking job failed." }, { status: 500 });
  }
}
