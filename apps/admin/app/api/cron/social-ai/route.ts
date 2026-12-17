import { NextResponse } from "next/server";
import { syncDealsFromOrders, withCronLock } from "@gumakart/db";
import { isCronAuthorized } from "@/lib/cron-auth";
import { runCartRecovery, runInquiryFollowups, sweepUnansweredChats } from "@/lib/social-automation";

/**
 * AI suite Phase 3, every 2 minutes:
 *  1. abandoned-cart & ghost-buyer recovery — one nudge per chat + link, 30 minutes after an unpaid
 *     checkout link, only while Meta's 24-hour window is still open (30-minute margin);
 *  2. safety net for the AI closer — chats whose last buyer message is still unanswered;
 *  2b. question-askers — one gentle follow-up for a chat that stopped at Interested or Quoted
 *     (asked, maybe got a quote, never got a link), 4 hours quiet, still inside the 24-hour window;
 *  3. GumaChat pipeline — each chat's deal follows its checkout link and order (sent, placed,
 *     delivered, cancelled).
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await withCronLock(
      "social-ai",
      async () => {
        const recovery = await runCartRecovery({ deadlineMs: 35_000 });
        const sweep = await sweepUnansweredChats({ deadlineMs: 30_000 });
        const followups = await runInquiryFollowups({ deadlineMs: 15_000 }).catch((error) => {
          console.error("[cron social-ai] inquiry follow-ups failed", error);
          return null;
        });
        // GumaChat pipeline (0055): move each chat's deal to where its link and order say it is.
        // Last and on its own short budget, and a failure here never fails the recovery run.
        const deals = await syncDealsFromOrders({ deadlineMs: 10_000 }).catch((error) => {
          console.error("[cron social-ai] deal sync failed", error);
          return null;
        });
        return { ...recovery, unanswered: sweep.checked, answered: sweep.sent, followups, deals };
      },
      300
    );
    if (!result) return NextResponse.json({ ok: true, skipped: "another run is still going" });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron social-ai]", error);
    return NextResponse.json({ ok: false, error: "Social AI run failed." }, { status: 500 });
  }
}
