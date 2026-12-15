import {
  PUBLISH_MAX_ATTEMPTS,
  checkDraft,
  checkPublishTime,
  claimDuePublishPosts,
  getPublishAccount,
  isPermanentPublishError,
  markPublishFailed,
  markPublished,
  publishTimeProducts,
  retryDelayMs,
  sweepStuckPublishing,
  type PublishPost,
} from "@gumakart/db";
import { openToken, publishMetaPost, type PublishTarget } from "@gumakart/services";
import { storefrontBase } from "@/lib/marketing-studio";
import { notifySeller } from "@/lib/social-automation";

/**
 * Studio auto-posting, phase 1 — the cron publisher (docs/STUDIO-AUTOPOST-PLAN.md).
 * Every minute: sweep runs that died mid-publish, claim due posts, re-check them against the catalog,
 * publish, record the result. Every failure reaches the seller as a push and on the post itself.
 */

/** Our uploads are stored as /uploads/... paths; Meta needs a full https URL it can fetch. */
export function absoluteMediaUrl(u: string): string {
  return u.startsWith("/") ? `${storefrontBase()}${u}` : u;
}

async function fail(post: PublishPost, error: string, retry: boolean): Promise<"retry" | "failed"> {
  const canRetry = retry && post.attempts < PUBLISH_MAX_ATTEMPTS;
  await markPublishFailed(post.id, { error, retryAt: canRetry ? new Date(Date.now() + retryDelayMs(post.attempts)) : null });
  if (!canRetry) {
    await notifySeller(post.tenantId, {
      title: "A scheduled post didn't go out",
      body: error.slice(0, 140),
      url: `/marketing/posts?post=${post.id}`,
      tag: `post-failed-${post.id}`,
    });
  }
  return canRetry ? "retry" : "failed";
}

export async function publishOne(post: PublishPost, opts: { videoWaitMs?: number } = {}): Promise<"published" | "retry" | "failed"> {
  // 1. Still a valid post for the platform (it was valid when approved; rules may have tightened).
  const problems = checkDraft({ platform: post.platform, kind: post.kind, caption: post.caption, mediaUrls: post.mediaUrls, linkUrl: post.linkUrl });
  if (problems.length) return fail(post, "This post isn't valid for the platform any more. Edit it and approve it again.", false);

  // 2. The catalog still matches what the seller approved.
  const block = checkPublishTime({
    productIds: post.productIds,
    products: await publishTimeProducts(post.tenantId, post.productIds),
    approvedPrices: post.approvedPrices,
  });
  if (block) return fail(post, `${block.text} Nothing was posted.`, false);

  // 3. The account is still there.
  const account = await getPublishAccount(post.tenantId, post.socialAccountId);
  if (!account || account.status !== "connected") return fail(post, "The account for this post is disconnected. Reconnect it in Channels.", false);
  const token = await openToken(account.accessTokenSealed);
  let target: PublishTarget;
  if (post.platform === "facebook") {
    target = { platform: "facebook", pageId: account.pageId ?? account.externalId, token };
  } else {
    const igUserId = account.platform === "instagram" ? account.externalId : account.igBusinessId;
    if (!igUserId) return fail(post, "No Instagram account is linked to this Page.", false);
    target = { platform: "instagram", igUserId, token };
  }

  // 4. Publish.
  const res = await publishMetaPost(
    target,
    { kind: post.kind, caption: post.caption, mediaUrls: post.mediaUrls.map(absoluteMediaUrl), linkUrl: post.linkUrl },
    opts
  );
  if (!res.ok) return fail(post, res.error, res.retry && !isPermanentPublishError(res.code));
  await markPublished(post.id, { externalPostId: res.postId, permalink: res.permalink });
  return "published";
}

export async function runPublisher(opts: { deadlineMs: number; batch?: number }) {
  const started = Date.now();
  const swept = await sweepStuckPublishing();
  for (const s of swept) {
    await notifySeller(s.tenantId, {
      title: "Check your Page",
      body: "A scheduled post was interrupted while publishing. It may already be live.",
      url: `/marketing/posts?post=${s.id}`,
      tag: `post-stuck-${s.id}`,
    });
  }
  const counts = { swept: swept.length, published: 0, retry: 0, failed: 0 };
  while (Date.now() - started < opts.deadlineMs) {
    const due = await claimDuePublishPosts(opts.batch ?? 5);
    if (due.length === 0) break;
    for (const post of due) {
      // Leave room for a slow video: claimed posts left over are swept and reported, never double-posted.
      const left = opts.deadlineMs - (Date.now() - started);
      const outcome = await publishOne(post, { videoWaitMs: Math.max(0, Math.min(40_000, left - 10_000)) }).catch(async (error) => {
        console.error("[social-publish]", error);
        return fail(post, "Something went wrong while publishing. Trying again shortly.", true);
      });
      counts[outcome] += 1;
    }
  }
  return counts;
}
