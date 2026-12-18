import assert from "node:assert/strict";
import { test } from "node:test";
import { CRON_JOBS, cronExpectations, dueJobs, summarizeCronBody } from "./cron-schedule";

const at = (iso: string) => Date.parse(iso) + 17_000; // seconds inside the minute don't matter
const paths = (iso: string) => dueJobs(at(iso)).map((j) => j.path);

test("cron schedule (one every-minute trigger)", async (t) => {
  await t.test("outbox, webhooks and payment checks every minute, 5-minute jobs on :x0/:x5", () => {
    assert.deepEqual(paths("2026-10-06T03:01:00Z"), ["/api/cron/outbox", "/api/cron/webhooks", "/api/cron/payment-checks", "/api/cron/social-posts", "/api/cron/auto-dispatch", "/api/cron/broadcasts"]);
    assert.deepEqual(paths("2026-10-06T03:05:00Z"), ["/api/cron/outbox", "/api/cron/webhooks", "/api/cron/payment-checks", "/api/cron/social-posts", "/api/cron/automations", "/api/cron/marketplaces", "/api/cron/campaigns", "/api/cron/loyalty", "/api/cron/auto-dispatch", "/api/cron/broadcasts"]);
  });
  await t.test("social AI (cart recovery + closer sweep) every 2 minutes", () => {
    assert.deepEqual(paths("2026-10-06T03:02:00Z"), ["/api/cron/outbox", "/api/cron/webhooks", "/api/cron/payment-checks", "/api/cron/social-posts", "/api/cron/social-ai"]);
    assert.ok(paths("2026-10-06T03:10:00Z").includes("/api/cron/social-ai"));
  });
  await t.test("AI suite Phases 4–5: broadcasts odd minutes, review loop :x3/:x8, printair hourly, segments nightly, payday alerts daily", () => {
    assert.ok(paths("2026-10-06T03:07:00Z").includes("/api/cron/broadcasts"));
    assert.ok(!paths("2026-10-06T03:02:00Z").includes("/api/cron/broadcasts"));
    assert.ok(paths("2026-10-06T03:07:00Z").includes("/api/cron/auto-dispatch"), "auto-dispatch on odd minutes");
    assert.ok(!paths("2026-10-06T03:02:00Z").includes("/api/cron/auto-dispatch"));
    assert.deepEqual(paths("2026-10-06T03:08:00Z"), ["/api/cron/outbox", "/api/cron/webhooks", "/api/cron/payment-checks", "/api/cron/social-posts", "/api/cron/social-ai", "/api/cron/review-loop"]);
    assert.ok(paths("2026-10-06T03:35:00Z").includes("/api/cron/printair"));
    assert.ok(paths("2026-10-06T18:45:00Z").includes("/api/cron/segments"));
    assert.ok(paths("2026-11-14T01:05:00Z").includes("/api/cron/payday-alerts"));
  });
  await t.test("parcel tracking every 5 minutes at :x4 / :x9", () => {
    assert.ok(paths("2026-10-06T03:04:00Z").includes("/api/cron/tracking"));
    assert.ok(paths("2026-10-06T03:59:00Z").includes("/api/cron/tracking"));
    assert.ok(!paths("2026-10-06T03:05:00Z").includes("/api/cron/tracking"));
    assert.ok(paths("2026-10-06T03:04:00Z").includes("/api/cron/gumapay"), "GumaPay matching with tracking");
    assert.ok(!paths("2026-10-06T03:05:00Z").includes("/api/cron/gumapay"));
    assert.ok(paths("2026-12-21T01:10:00Z").includes("/api/cron/gumapay-cod-alerts"), "COD alerts Monday 09:10 Manila");
    assert.ok(!paths("2026-12-22T01:10:00Z").includes("/api/cron/gumapay-cod-alerts"));
    assert.ok(!paths("2026-12-21T01:11:00Z").includes("/api/cron/gumapay-cod-alerts"));
  });
  await t.test("hourly jobs at their minute; daily/weekly at their hour", () => {
    assert.ok(paths("2026-10-06T03:20:00Z").includes("/api/cron/expire-orders"));
    assert.ok(paths("2026-10-06T03:50:00Z").includes("/api/cron/billing"));
    assert.ok(paths("2026-10-06T09:00:00Z").includes("/api/cron/agent-reminders"));
    assert.ok(paths("2026-10-05T02:00:00Z").includes("/api/cron/agents?mode=weekly"), "Monday 02:00 UTC");
    assert.ok(!paths("2026-10-06T02:00:00Z").includes("/api/cron/agents?mode=weekly"));
  });
  await t.test("every job is due at least once within its max gap", () => {
    const start = Date.parse("2026-10-05T00:00:00Z");
    for (const job of CRON_JOBS) {
      let last = start;
      let maxGap = 0;
      for (let m = 0; m < 8 * 24 * 60; m++) {
        const ts = start + m * 60_000;
        if (job.due(new Date(ts))) {
          maxGap = Math.max(maxGap, (ts - last) / 60_000);
          last = ts;
        }
      }
      assert.ok(maxGap <= job.maxGapMinutes, `${job.path}: gap ${maxGap} > ${job.maxGapMinutes}`);
    }
    assert.equal(cronExpectations()["/api/cron/outbox"], 10);
  });
  await t.test("summaries keep short scalar fields only", () => {
    assert.equal(summarizeCronBody('{"ok":true,"sent":3,"failed":0,"rows":[1,2],"note":"fine"}'), "sent=3 failed=0 note=fine");
    assert.equal(summarizeCronBody("<html>502</html>"), "<html>502</html>");
  });
});
