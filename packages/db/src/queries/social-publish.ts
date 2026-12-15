import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb } from "../client";
import { contentQueue, productVariants, products, socialAccounts, socialAutomationRules } from "../schema/index";
import type { PublishKind, PublishState } from "../schema/index";
import { PUBLISH_STUCK_MS, canSellerMove, isEditable, priceSnapshot, type PriceSnapshot } from "../types/social-publish";

/**
 * Studio auto-posting, phase 1 (docs/STUDIO-AUTOPOST-PLAN.md): publishing state on content_queue rows.
 * publish_state NULL = a draft nobody has approved (or a post the seller publishes by hand).
 * content_queue.status is kept in step for the older screens: draft / approved / scheduled / posted / skipped.
 */

export const PUBLISHER_AGENT_KEY = "studio_publisher";

type LegacyStatus = "draft" | "approved" | "scheduled" | "posted" | "skipped";
function legacyStatus(state: PublishState | null): LegacyStatus {
  switch (state) {
    case null:
    case "failed":
      return "draft";
    case "approved":
      return "approved";
    case "scheduled":
    case "publishing":
      return "scheduled";
    case "published":
      return "posted";
    case "cancelled":
      return "skipped";
  }
}

export interface PublishPost {
  id: string;
  tenantId: string;
  socialAccountId: string | null;
  accountName: string | null;
  accountPlatform: string | null;
  platform: "facebook" | "instagram";
  kind: PublishKind;
  caption: string;
  mediaUrls: string[];
  linkUrl: string | null;
  productIds: string[];
  state: PublishState | null;
  scheduledFor: Date | null;
  approvedAt: Date | null;
  approvedBy: string | null;
  attempts: number;
  lastError: string | null;
  externalPostId: string | null;
  permalink: string | null;
  postedAt: Date | null;
  createdAt: Date;
  approvedPrices: PriceSnapshot;
}

type Row = typeof contentQueue.$inferSelect;

function toPost(r: Row, account?: { name: string; platform: string } | null): PublishPost {
  const out = (r.outputJson ?? {}) as { approvedPrices?: PriceSnapshot };
  return {
    id: r.id,
    tenantId: r.tenantId,
    socialAccountId: r.socialAccountId,
    accountName: account?.name ?? null,
    accountPlatform: account?.platform ?? null,
    platform: r.platform === "instagram" ? "instagram" : "facebook",
    kind: r.publishKind ?? (r.mediaUrls.length > 1 ? "carousel" : r.mediaUrls.length ? "photo" : "text"),
    caption: r.body,
    mediaUrls: r.mediaUrls,
    linkUrl: r.linkUrl,
    productIds: r.productIds,
    state: r.publishState ?? null,
    scheduledFor: r.scheduledFor,
    approvedAt: r.approvedAt,
    approvedBy: r.approvedBy,
    attempts: r.publishAttempts,
    lastError: r.lastError,
    externalPostId: r.externalPostId,
    permalink: r.permalink,
    postedAt: r.postedAt,
    createdAt: r.createdAt,
    approvedPrices: out.approvedPrices ?? {},
  };
}

export async function listPublishPosts(tenantId: string, limit = 60): Promise<PublishPost[]> {
  const rows = await getDb()
    .select({ post: contentQueue, account: { name: socialAccounts.name, platform: socialAccounts.platform } })
    .from(contentQueue)
    .leftJoin(socialAccounts, eq(socialAccounts.id, contentQueue.socialAccountId))
    .where(and(eq(contentQueue.tenantId, tenantId), inArray(contentQueue.platform, ["facebook", "instagram"])))
    .orderBy(desc(sql`coalesce(${contentQueue.scheduledFor}, ${contentQueue.createdAt})`))
    .limit(Math.min(Math.max(limit, 1), 200));
  return rows.map(({ post, account }) => toPost(post, account?.name ? account : null));
}

export async function getPublishPost(tenantId: string, id: string): Promise<PublishPost | null> {
  const [row] = await getDb()
    .select({ post: contentQueue, account: { name: socialAccounts.name, platform: socialAccounts.platform } })
    .from(contentQueue)
    .leftJoin(socialAccounts, eq(socialAccounts.id, contentQueue.socialAccountId))
    .where(and(eq(contentQueue.id, id), eq(contentQueue.tenantId, tenantId)))
    .limit(1);
  return row ? toPost(row.post, row.account?.name ? row.account : null) : null;
}

export interface PublishDraftInput {
  socialAccountId: string;
  platform: "facebook" | "instagram";
  kind: PublishKind;
  caption: string;
  mediaUrls: string[];
  linkUrl: string | null;
  productIds: string[];
  title?: string | null;
}

/** The account must belong to the shop and be able to post on that platform. */
export async function assertPostAccount(tenantId: string, accountId: string, platform: "facebook" | "instagram") {
  const [acc] = await getDb()
    .select()
    .from(socialAccounts)
    .where(and(eq(socialAccounts.id, accountId), eq(socialAccounts.tenantId, tenantId)))
    .limit(1);
  if (!acc) return null;
  // A Facebook post goes through a Messenger (Page) account; an Instagram post needs an IG account, or a Page
  // with an Instagram Business account behind it.
  if (platform === "facebook" && acc.platform !== "messenger") return null;
  if (platform === "instagram" && acc.platform !== "instagram" && !acc.igBusinessId) return null;
  return acc;
}

/** New drafts start unapproved. */
export async function createPublishDraft(tenantId: string, input: PublishDraftInput): Promise<PublishPost> {
  const [row] = await getDb()
    .insert(contentQueue)
    .values({
      tenantId,
      agentKey: PUBLISHER_AGENT_KEY,
      platform: input.platform,
      title: (input.title ?? input.caption.split("\n")[0] ?? "Post").slice(0, 255) || "Post",
      body: input.caption,
      status: "draft",
      socialAccountId: input.socialAccountId,
      publishKind: input.kind,
      mediaUrls: input.mediaUrls,
      linkUrl: input.linkUrl,
      productIds: input.productIds,
      outputJson: { source: "studio_publisher" },
    })
    .returning();
  return toPost(row!);
}

export type PublishMutation = { ok: true; post: PublishPost } | { ok: false; reason: "not_found" | "locked" | "bad_transition" };

/** Any edit drops the approval: what publishes is always exactly what someone approved. */
export async function updatePublishDraft(tenantId: string, id: string, input: PublishDraftInput): Promise<PublishMutation> {
  const current = await getPublishPost(tenantId, id);
  if (!current) return { ok: false, reason: "not_found" };
  if (!isEditable(current.state)) return { ok: false, reason: "locked" };
  const [row] = await getDb()
    .update(contentQueue)
    .set({
      platform: input.platform,
      body: input.caption,
      socialAccountId: input.socialAccountId,
      publishKind: input.kind,
      mediaUrls: input.mediaUrls,
      linkUrl: input.linkUrl,
      productIds: input.productIds,
      publishState: null,
      status: "draft",
      approvedBy: null,
      approvedAt: null,
      scheduledFor: null,
      nextAttemptAt: null,
      lastError: null,
    })
    .where(
      and(
        eq(contentQueue.id, id),
        eq(contentQueue.tenantId, tenantId),
        sql`(${contentQueue.publishState} is null or ${contentQueue.publishState} in ('approved','scheduled','failed','cancelled'))`
      )
    )
    .returning();
  return row ? { ok: true, post: toPost(row) } : { ok: false, reason: "locked" };
}

/** Current prices per product, for the approval snapshot. */
export async function currentProductPrices(tenantId: string, productIds: string[]): Promise<PriceSnapshot> {
  if (productIds.length === 0) return {};
  const rows = await getDb()
    .select({ productId: productVariants.productId, price: productVariants.price })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(and(eq(products.tenantId, tenantId), inArray(productVariants.productId, productIds), eq(productVariants.active, true)));
  const by = new Map<string, number[]>();
  for (const r of rows) by.set(r.productId, [...(by.get(r.productId) ?? []), Number(r.price)]);
  return priceSnapshot([...by].map(([id, prices]) => ({ id, prices })));
}

/**
 * Approve (and optionally schedule). Records who approved and the prices at that moment.
 * `at` null = approved without a time ("approved"); a date = "scheduled".
 */
export async function approvePublishPost(
  tenantId: string,
  id: string,
  input: { userId: string; at: Date | null }
): Promise<PublishMutation> {
  const current = await getPublishPost(tenantId, id);
  if (!current) return { ok: false, reason: "not_found" };
  const to: PublishState = input.at ? "scheduled" : "approved";
  if (!canSellerMove(current.state, to) && current.state !== to) return { ok: false, reason: "bad_transition" };
  const approvedPrices = await currentProductPrices(tenantId, current.productIds);
  const [row] = await getDb()
    .update(contentQueue)
    .set({
      publishState: to,
      status: legacyStatus(to),
      approvedBy: input.userId,
      approvedAt: sql`now()`,
      scheduledFor: input.at,
      publishAttempts: 0,
      nextAttemptAt: null,
      lastError: null,
      outputJson: sql`coalesce(${contentQueue.outputJson}, '{}'::jsonb) || ${JSON.stringify({ approvedPrices })}::jsonb`,
    })
    .where(
      and(
        eq(contentQueue.id, id),
        eq(contentQueue.tenantId, tenantId),
        current.state === null ? isNull(contentQueue.publishState) : eq(contentQueue.publishState, current.state)
      )
    )
    .returning();
  return row ? { ok: true, post: toPost(row) } : { ok: false, reason: "bad_transition" };
}

export async function cancelPublishPost(tenantId: string, id: string): Promise<PublishMutation> {
  const [row] = await getDb()
    .update(contentQueue)
    .set({ publishState: "cancelled", status: "skipped", nextAttemptAt: null })
    .where(
      and(
        eq(contentQueue.id, id),
        eq(contentQueue.tenantId, tenantId),
        sql`(${contentQueue.publishState} is null or ${contentQueue.publishState} in ('approved','scheduled','failed'))`
      )
    )
    .returning();
  if (row) return { ok: true, post: toPost(row) };
  return (await getPublishPost(tenantId, id)) ? { ok: false, reason: "bad_transition" } : { ok: false, reason: "not_found" };
}

// ─── Publisher (cron) ────────────────────────────────────────────────────────

/**
 * Claim due posts for one run. The row lock + state change means two overlapping runs never get the
 * same post; the claim also counts the attempt.
 */
export async function claimDuePublishPosts(limit: number): Promise<PublishPost[]> {
  const rows = (await getDb().execute(sql`
    update content_queue set
      publish_state = 'publishing',
      publish_started_at = now(),
      publish_attempts = publish_attempts + 1
    where id in (
      select id from content_queue
      where publish_state = 'scheduled'
        and scheduled_for <= now()
        and (next_attempt_at is null or next_attempt_at <= now())
      order by scheduled_for
      limit ${Math.min(Math.max(limit, 1), 50)}
      for update skip locked
    )
    returning id, tenant_id
  `)) as unknown as Array<{ id: string; tenant_id: string }>;
  const list = Array.isArray(rows) ? rows : ((rows as { rows?: Array<{ id: string; tenant_id: string }> }).rows ?? []);
  const out: PublishPost[] = [];
  for (const r of list) {
    const p = await getPublishPost(r.tenant_id, r.id);
    if (p) out.push(p);
  }
  return out;
}

/** Published: store the platform id and switch on any comment-to-DM rule attached to this post. */
export async function markPublished(id: string, input: { externalPostId: string; permalink: string | null }): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .update(contentQueue)
      .set({
        publishState: "published",
        status: "posted",
        externalPostId: input.externalPostId.slice(0, 120),
        permalink: input.permalink,
        postedAt: sql`now()`,
        lastError: null,
        nextAttemptAt: null,
      })
      .where(and(eq(contentQueue.id, id), eq(contentQueue.publishState, "publishing")))
      .returning({ id: contentQueue.id, tenantId: contentQueue.tenantId });
    if (!row) return false;
    await tx
      .update(socialAutomationRules)
      .set({ postId: input.externalPostId, postUrl: input.permalink, updatedAt: sql`now()` })
      .where(
        and(eq(socialAutomationRules.contentQueueId, id), eq(socialAutomationRules.tenantId, row.tenantId), isNull(socialAutomationRules.postId))
      );
    return true;
  });
}

/** `retryAt` set = try again later (back to scheduled); null = failed for good. */
export async function markPublishFailed(id: string, input: { error: string; retryAt: Date | null }): Promise<void> {
  await getDb()
    .update(contentQueue)
    .set(
      input.retryAt
        ? { publishState: "scheduled", status: "scheduled", nextAttemptAt: input.retryAt, lastError: input.error.slice(0, 300) }
        : { publishState: "failed", status: "draft", nextAttemptAt: null, lastError: input.error.slice(0, 300) }
    )
    .where(and(eq(contentQueue.id, id), eq(contentQueue.publishState, "publishing")));
}

/**
 * A run that died mid-publish leaves the post in "publishing". Meta may already have posted it, so it is
 * never retried: it becomes failed with a note to check the Page. Returns the posts swept.
 */
export async function sweepStuckPublishing(now: Date = new Date()): Promise<Array<{ id: string; tenantId: string }>> {
  return getDb()
    .update(contentQueue)
    .set({
      publishState: "failed",
      status: "draft",
      lastError: "Publishing was interrupted. Check your Page before scheduling it again: it may already be posted.",
    })
    .where(and(eq(contentQueue.publishState, "publishing"), lt(contentQueue.publishStartedAt, new Date(now.getTime() - PUBLISH_STUCK_MS))))
    .returning({ id: contentQueue.id, tenantId: contentQueue.tenantId });
}

/** Catalog facts for the publish-time check. */
export async function publishTimeProducts(tenantId: string, productIds: string[]) {
  if (productIds.length === 0) return [];
  const rows = await getDb()
    .select({
      id: products.id,
      title: products.title,
      status: products.status,
      trackInventory: products.trackInventory,
      metadata: products.metadataJson,
      price: productVariants.price,
      stock: productVariants.stockQty,
      variantActive: productVariants.active,
    })
    .from(products)
    .leftJoin(productVariants, eq(productVariants.productId, products.id))
    .where(and(eq(products.tenantId, tenantId), inArray(products.id, productIds)))
    .orderBy(asc(products.id));
  const by = new Map<string, { id: string; title: string; active: boolean; inStock: boolean; prices: number[] }>();
  for (const r of rows) {
    const p = by.get(r.id) ?? {
      id: r.id,
      title: r.title,
      active: r.status === "active",
      inStock: r.trackInventory === false || Boolean(r.metadata?.preorder?.enabled),
      prices: [],
    };
    if (r.variantActive && r.price != null) {
      p.prices.push(Number(r.price));
      if ((r.stock ?? 0) > 0) p.inStock = true;
    }
    by.set(r.id, p);
  }
  return [...by.values()];
}

/** Account + sealed token for publishing. */
export async function getPublishAccount(tenantId: string, accountId: string | null) {
  if (!accountId) return null;
  const [acc] = await getDb()
    .select()
    .from(socialAccounts)
    .where(and(eq(socialAccounts.id, accountId), eq(socialAccounts.tenantId, tenantId)))
    .limit(1);
  return acc ?? null;
}
