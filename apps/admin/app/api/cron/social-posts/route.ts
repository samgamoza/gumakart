import { NextResponse } from "next/server";
import { withCronLock } from "@gumakart/db";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runPublisher } from "@/lib/social-publish";

/** Studio auto-posting: publish approved posts that are due to the shop's Page / Instagram. Every minute. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  try {
    const result = await withCronLock("social-posts", () => runPublisher({ deadlineMs: 50_000 }), 120);
    if (!result) return NextResponse.json({ ok: true, skipped: "another run is still going" });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron social-posts]", error);
    return NextResponse.json({ ok: false, error: "Publishing run failed." }, { status: 500 });
  }
}
