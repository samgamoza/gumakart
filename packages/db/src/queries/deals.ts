import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb } from "../client";
import { customers, deals, socialThreads } from "../schema/index";
import type { DealItem, DealStage, SocialPlatform } from "../schema/index";
import { phoneForStorage, phoneMatchVariants } from "../types/chat-identity";
import { ACTIVE_DEAL_STAGES, canTransition, conversionStatusForStage, isActiveDealStage, stageForConversionStatus } from "../types/deal-pipeline";

/**
 * GumaChat pipeline and cross-channel identity (migration 0055).
 *
 * Identity: a chat (social_threads row) is tied to the shop's customer record once the buyer's
 * phone is known. Several chats tied to one customer are that buyer's channels.
 *
 * Deals: one sale in progress per chat. Every stage change goes through moveDeal, which checks
 * the move against types/deal-pipeline.ts and keeps social_threads.conversion_status in step.
 */

export type DealRow = typeof deals.$inferSelect;

// ─── Identity ─────────────────────────────────────────────────────────────────

export type LinkThreadResult =
  | { status: "linked"; customerId: string; createdCustomer: boolean }
  | { status: "already_linked"; customerId: string }
  /** The chat is tied to a different customer already. Nothing changed; a person decides. */
  | { status: "conflict"; customerId: string; otherCustomerId: string }
  | { status: "invalid_phone" }
  | { status: "not_found" };

/**
 * Tie a chat to the customer with this phone, creating the customer if the shop has none yet.
 * Never moves a chat that is already tied to another customer, and never rewrites what the shop
 * already knows about a customer: a name is only filled in where it is blank.
 */
export async function linkThreadToCustomerByPhone(
  tenantId: string,
  threadId: string,
  input: { phone: string; name?: string | null }
): Promise<LinkThreadResult> {
  const stored = phoneForStorage(input.phone);
  const variants = phoneMatchVariants(input.phone);
  if (!stored || !variants.length) return { status: "invalid_phone" };
  const name = input.name?.trim().slice(0, 255) || null;

  return getDb().transaction(async (tx) => {
    const [thread] = await tx
      .select({ id: socialThreads.id, customerId: socialThreads.customerId, buyerName: socialThreads.buyerName })
      .from(socialThreads)
      .where(and(eq(socialThreads.id, threadId), eq(socialThreads.tenantId, tenantId)))
      .limit(1)
      .for("update");
    if (!thread) return { status: "not_found" } as const;

    // Oldest row wins when earlier orders stored the same number in two spellings.
    const [existing] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), inArray(customers.phone, variants)))
      .orderBy(asc(customers.createdAt))
      .limit(1);

    let customerId = existing?.id ?? null;
    let createdCustomer = false;
    if (!customerId) {
      const [made] = await tx
        .insert(customers)
        .values({ tenantId, phone: stored, name: name ?? thread.buyerName ?? null })
        .onConflictDoNothing({ target: [customers.tenantId, customers.phone] })
        .returning({ id: customers.id });
      if (made) {
        customerId = made.id;
        createdCustomer = true;
      } else {
        // Another request made the same customer a moment ago.
        const [raced] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.tenantId, tenantId), eq(customers.phone, stored))).limit(1);
        customerId = raced?.id ?? null;
      }
    } else if (name) {
      await tx
        .update(customers)
        .set({ name: sql`coalesce(nullif(${customers.name}, ''), ${name})`, updatedAt: new Date() })
        .where(and(eq(customers.id, customerId), eq(customers.tenantId, tenantId)));
    }
    if (!customerId) return { status: "not_found" } as const;

    if (thread.customerId === customerId) return { status: "already_linked", customerId } as const;
    if (thread.customerId) return { status: "conflict", customerId: thread.customerId, otherCustomerId: customerId } as const;

    await tx.update(socialThreads).set({ customerId }).where(and(eq(socialThreads.id, threadId), eq(socialThreads.tenantId, tenantId)));
    // Deals made before the phone was known now belong to the customer too.
    await tx
      .update(deals)
      .set({ customerId, updatedAt: new Date() })
      .where(and(eq(deals.tenantId, tenantId), eq(deals.socialThreadId, threadId), isNull(deals.customerId)));
    return { status: "linked", customerId, createdCustomer } as const;
  });
}

export interface CustomerChatIdentity {
  threadId: string;
  platform: SocialPlatform;
  externalUserId: string;
  buyerName: string | null;
  lastMessageAt: Date;
}

/** Every chat tied to this customer: their channels, newest first. */
export async function listCustomerChatIdentities(tenantId: string, customerId: string): Promise<CustomerChatIdentity[]> {
  return getDb()
    .select({
      threadId: socialThreads.id,
      platform: socialThreads.platform,
      externalUserId: socialThreads.externalUserId,
      buyerName: socialThreads.buyerName,
      lastMessageAt: socialThreads.lastMessageAt,
    })
    .from(socialThreads)
    .where(and(eq(socialThreads.tenantId, tenantId), eq(socialThreads.customerId, customerId)))
    .orderBy(desc(socialThreads.lastMessageAt));
}

// ─── Deals ────────────────────────────────────────────────────────────────────

/** The deal still being worked on this chat, if any. */
export async function getActiveDealForThread(tenantId: string, threadId: string): Promise<DealRow | null> {
  const [row] = await getDb()
    .select()
    .from(deals)
    .where(and(eq(deals.tenantId, tenantId), eq(deals.socialThreadId, threadId), inArray(deals.stage, ACTIVE_DEAL_STAGES)))
    .limit(1);
  return row ?? null;
}

/**
 * The deal being worked on this chat, made on first use. A chat that was already part-way
 * (a checkout link was sent before the pipeline existed) starts at the matching stage; one that
 * had already converted or been lost starts a fresh lead, since that sale is finished.
 */
export async function getOrCreateActiveDeal(tenantId: string, threadId: string): Promise<DealRow | null> {
  const db = getDb();
  const current = await getActiveDealForThread(tenantId, threadId);
  if (current) return current;

  const [thread] = await db
    .select({ id: socialThreads.id, customerId: socialThreads.customerId, conversionStatus: socialThreads.conversionStatus, activeCheckoutLinkId: socialThreads.activeCheckoutLinkId })
    .from(socialThreads)
    .where(and(eq(socialThreads.id, threadId), eq(socialThreads.tenantId, tenantId)))
    .limit(1);
  if (!thread) return null;

  const inherited = stageForConversionStatus(thread.conversionStatus);
  const stage: DealStage = isActiveDealStage(inherited) ? inherited : "NEW_LEAD";
  const [made] = await db
    .insert(deals)
    .values({
      tenantId,
      socialThreadId: threadId,
      customerId: thread.customerId,
      stage,
      checkoutLinkId: stage === "PAYMENT_PENDING" ? thread.activeCheckoutLinkId : null,
    })
    // The partial unique index allows one active deal per chat; a concurrent insert loses quietly.
    .onConflictDoNothing()
    .returning();
  return made ?? (await getActiveDealForThread(tenantId, threadId));
}

export interface MoveDealPatch {
  items?: DealItem[];
  totalAmount?: string;
  checkoutLinkId?: string | null;
  orderId?: string | null;
  lostReason?: string | null;
  followupScheduledAt?: Date | null;
}

export type MoveDealResult =
  | { ok: true; deal: DealRow; changed: boolean }
  | { ok: false; reason: "not_found" }
  /** The pipeline does not allow this move (for example delivering an unpaid deal). */
  | { ok: false; reason: "illegal_move"; from: DealStage; to: DealStage }
  /** Reopening a lost deal while the chat already has another deal being worked. */
  | { ok: false; reason: "active_deal_exists" };

/**
 * Move a deal to a stage and/or update what it holds. The only place a deal's stage changes.
 * Sets closed_at and fulfilled_at as the deal reaches those stages, clears a scheduled
 * follow-up when the deal leaves the stages that have one, and keeps the chat's older
 * conversion status in step (an escalated chat stays escalated: that says who is answering).
 */
export async function moveDeal(tenantId: string, dealId: string, to: DealStage, patch: MoveDealPatch = {}): Promise<MoveDealResult> {
  return getDb().transaction(async (tx) => {
    const [deal] = await tx
      .select()
      .from(deals)
      .where(and(eq(deals.id, dealId), eq(deals.tenantId, tenantId)))
      .limit(1)
      .for("update");
    if (!deal) return { ok: false, reason: "not_found" } as const;
    const from = deal.stage;
    if (!canTransition(from, to)) return { ok: false, reason: "illegal_move", from, to } as const;

    const stageChanged = from !== to;
    if (stageChanged && from === "CLOSED_LOST" && deal.socialThreadId) {
      const [other] = await tx
        .select({ id: deals.id })
        .from(deals)
        .where(and(eq(deals.tenantId, tenantId), eq(deals.socialThreadId, deal.socialThreadId), inArray(deals.stage, ACTIVE_DEAL_STAGES)))
        .limit(1);
      if (other) return { ok: false, reason: "active_deal_exists" } as const;
    }

    const now = new Date();
    const hasPatch = Object.values(patch).some((v) => v !== undefined);
    if (!stageChanged && !hasPatch) return { ok: true, deal, changed: false } as const;

    const [updated] = await tx
      .update(deals)
      .set({
        stage: to,
        updatedAt: now,
        ...(patch.items !== undefined ? { items: patch.items } : {}),
        ...(patch.totalAmount !== undefined ? { totalAmount: patch.totalAmount } : {}),
        ...(patch.checkoutLinkId !== undefined ? { checkoutLinkId: patch.checkoutLinkId } : {}),
        ...(patch.orderId !== undefined ? { orderId: patch.orderId } : {}),
        ...(patch.lostReason !== undefined ? { lostReason: patch.lostReason?.slice(0, 200) ?? null } : {}),
        ...(patch.followupScheduledAt !== undefined ? { followupScheduledAt: patch.followupScheduledAt } : {}),
        ...(stageChanged && (to === "CLOSED_WON" || to === "CLOSED_LOST") ? { closedAt: now } : {}),
        ...(stageChanged && to === "FULFILLED" ? { fulfilledAt: now } : {}),
        // A reopened deal is live again: it is no longer closed, and the old reason no longer applies.
        ...(stageChanged && to === "NEW_LEAD" ? { closedAt: null, lostReason: null } : {}),
        // Nothing left to chase once a deal is lost.
        ...(stageChanged && to === "CLOSED_LOST" && patch.followupScheduledAt === undefined ? { followupScheduledAt: null } : {}),
      })
      .where(and(eq(deals.id, dealId), eq(deals.tenantId, tenantId)))
      .returning();

    if (stageChanged && deal.socialThreadId) {
      await tx
        .update(socialThreads)
        .set({ conversionStatus: sql`case when ${socialThreads.conversionStatus} = 'escalated' then 'escalated' else ${conversionStatusForStage(to)} end` })
        .where(and(eq(socialThreads.id, deal.socialThreadId), eq(socialThreads.tenantId, tenantId)));
    }
    return { ok: true, deal: updated!, changed: true } as const;
  });
}

export interface DealBoardRow {
  id: string;
  stage: DealStage;
  totalAmount: string;
  itemCount: number;
  threadId: string | null;
  platform: SocialPlatform | null;
  buyerName: string | null;
  customerId: string | null;
  customerName: string | null;
  followupScheduledAt: Date | null;
  updatedAt: Date;
}

/** Deals for the pipeline board, most recently touched first. Pass stages to narrow it. */
export async function listDealsForBoard(tenantId: string, opts: { stages?: DealStage[]; limit?: number } = {}): Promise<DealBoardRow[]> {
  const rows = await getDb()
    .select({
      id: deals.id,
      stage: deals.stage,
      totalAmount: deals.totalAmount,
      items: deals.items,
      threadId: deals.socialThreadId,
      platform: socialThreads.platform,
      buyerName: socialThreads.buyerName,
      customerId: deals.customerId,
      customerName: customers.name,
      followupScheduledAt: deals.followupScheduledAt,
      updatedAt: deals.updatedAt,
    })
    .from(deals)
    .leftJoin(socialThreads, eq(socialThreads.id, deals.socialThreadId))
    .leftJoin(customers, eq(customers.id, deals.customerId))
    .where(and(eq(deals.tenantId, tenantId), opts.stages?.length ? inArray(deals.stage, opts.stages) : undefined))
    .orderBy(desc(deals.updatedAt))
    .limit(Math.min(Math.max(opts.limit ?? 100, 1), 500));
  return rows.map(({ items, ...r }) => ({ ...r, itemCount: (items ?? []).reduce((n, i) => n + (Number(i.quantity) || 0), 0) }));
}

// ─── Orchestrator: deals follow the shop's real links and orders ──────────────

/** Tie a chat to a customer the shop already has (the one on the buyer's order). Never moves a linked chat. */
export async function linkThreadToCustomer(tenantId: string, threadId: string, customerId: string): Promise<boolean> {
  return getDb().transaction(async (tx) => {
    const [customer] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, customerId), eq(customers.tenantId, tenantId))).limit(1);
    if (!customer) return false;
    const linked = await tx
      .update(socialThreads)
      .set({ customerId })
      .where(and(eq(socialThreads.id, threadId), eq(socialThreads.tenantId, tenantId), isNull(socialThreads.customerId)))
      .returning({ id: socialThreads.id });
    if (!linked.length) return false;
    await tx
      .update(deals)
      .set({ customerId, updatedAt: new Date() })
      .where(and(eq(deals.tenantId, tenantId), eq(deals.socialThreadId, threadId), isNull(deals.customerId)));
    return true;
  });
}

/** What a checkout link holds, priced from the catalog as it stands now: the deal's quote snapshot. */
async function quoteForCheckoutLink(tenantId: string, linkId: string): Promise<{ items: DealItem[]; totalAmount: string }> {
  const rows = (await getDb().execute(sql`
    select i.product_id, i.variant_id, i.quantity, p.title as product_title, v.title as variant_title,
           coalesce(v.price, p.base_price)::text as unit_price
    from checkout_link_items i
    join checkout_links l on l.id = i.link_id and l.tenant_id = ${tenantId}
    join products p on p.id = i.product_id
    left join product_variants v on v.id = i.variant_id
    where i.link_id = ${linkId}
    order by i.sort_order
  `)) as unknown as Array<{ product_id: string; variant_id: string | null; quantity: number; product_title: string; variant_title: string | null; unit_price: string }>;
  const items: DealItem[] = rows.map((r) => ({
    productId: r.product_id,
    variantId: r.variant_id,
    title: r.variant_title && r.variant_title.toLowerCase() !== "default" ? `${r.product_title} · ${r.variant_title}` : r.product_title,
    quantity: Number(r.quantity) || 1,
    unitPrice: Number(r.unit_price).toFixed(2),
  }));
  const total = items.reduce((sum, i) => sum + Math.round(Number(i.unitPrice) * 100) * i.quantity, 0);
  return { items, totalAmount: (total / 100).toFixed(2) };
}

export interface DealSyncResult {
  /** Deals moved to "waiting for payment" because a checkout link went out in the chat. */
  linksSent: number;
  /** Deals closed as won because the buyer placed or paid the order. */
  ordersPlaced: number;
  /** Deals marked delivered. */
  delivered: number;
  /** Deals marked lost because their order was cancelled or voided. */
  cancelled: number;
  /** Rows looked at that needed no change or whose move the pipeline did not allow. */
  skipped: number;
}

/**
 * The order orchestrator's bookkeeping: move every chat deal to where the shop's own records
 * say it is. Runs from the two-minute chat job, across shops, and is safe to run again at any
 * time: each pass only picks rows that still disagree, and every move goes through moveDeal.
 *
 *  1. A checkout link was sent in the chat         → PAYMENT_PENDING, with the quote.
 *  2. The buyer placed or paid an order from it    → CLOSED_WON, order attached, chat tied to the customer.
 *  3. The order was delivered or completed         → FULFILLED.
 *  4. The order was cancelled or voided            → CLOSED_LOST.
 *
 * "Placed" matches markConvertedThreads: paid, COD due, or a payment screenshot awaiting the
 * seller's check, on an order that is not voided or cancelled.
 */
export async function syncDealsFromOrders(opts: { limit?: number; deadlineMs?: number } = {}): Promise<DealSyncResult> {
  const db = getDb();
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const deadline = Date.now() + (opts.deadlineMs ?? 15_000);
  const out: DealSyncResult = { linksSent: 0, ordersPlaced: 0, delivered: 0, cancelled: 0, skipped: 0 };
  const late = () => Date.now() > deadline;

  // 1. Checkout link sent.
  // tenant-scope: system — cron over every shop; each row carries its own tenant id.
  const sent = (await db.execute(sql`
    select t.tenant_id, t.id as thread_id, t.active_checkout_link_id as link_id
    from social_threads t
    where t.conversion_status = 'checkout_started' and t.active_checkout_link_id is not null
      and not exists (
        select 1 from deals d
        where d.social_thread_id = t.id and d.checkout_link_id = t.active_checkout_link_id
          and d.stage in ('PAYMENT_PENDING', 'CLOSED_WON', 'FULFILLED', 'CLOSED_LOST')
      )
    order by t.checkout_link_sent_at nulls last
    limit ${limit}
  `)) as unknown as Array<{ tenant_id: string; thread_id: string; link_id: string }>;
  for (const row of sent) {
    if (late()) return out;
    const deal = await getOrCreateActiveDeal(row.tenant_id, row.thread_id);
    if (!deal) {
      out.skipped += 1;
      continue;
    }
    const quote = await quoteForCheckoutLink(row.tenant_id, row.link_id);
    const moved = await moveDeal(row.tenant_id, deal.id, "PAYMENT_PENDING", { checkoutLinkId: row.link_id, ...quote });
    if (moved.ok && moved.changed) out.linksSent += 1;
    else out.skipped += 1;
  }

  // 1b. Checkout link sent by the seller from the inbox. Those links are not recorded on the chat
  // the way the AI closer's are, so they are read from the chat's latest link message. A link
  // that already has a deal on this chat, in any stage, is never picked again.
  // tenant-scope: system — cron over every shop; each row carries its own tenant id.
  const sentByHand = (await db.execute(sql`
    select t.tenant_id, t.id as thread_id, l.id as link_id
    from social_threads t
    join lateral (
      select m.payload_json->>'checkoutLinkId' as link_id
      from social_messages m
      where m.thread_id = t.id and m.direction = 'out' and m.kind = 'link' and m.status <> 'failed'
        and m.payload_json->>'checkoutLinkId' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      order by m.created_at desc
      limit 1
    ) m on true
    join checkout_links l on l.id = m.link_id::uuid and l.tenant_id = t.tenant_id
    where t.conversion_status in ('open', 'cart', 'checkout_started')
      and t.last_message_at > now() - interval '30 days'
      and not exists (select 1 from deals d where d.social_thread_id = t.id and d.checkout_link_id = l.id)
    order by t.last_message_at
    limit ${limit}
  `)) as unknown as Array<{ tenant_id: string; thread_id: string; link_id: string }>;
  for (const row of sentByHand) {
    if (late()) return out;
    const deal = await getOrCreateActiveDeal(row.tenant_id, row.thread_id);
    if (!deal) {
      out.skipped += 1;
      continue;
    }
    const quote = await quoteForCheckoutLink(row.tenant_id, row.link_id);
    const moved = await moveDeal(row.tenant_id, deal.id, "PAYMENT_PENDING", { checkoutLinkId: row.link_id, ...quote });
    if (moved.ok && moved.changed) out.linksSent += 1;
    else out.skipped += 1;
  }

  // 2. Order placed or paid from a chat.
  // tenant-scope: system — cron over every shop; each row carries its own tenant id.
  const placed = (await db.execute(sql`
    select o.tenant_id, o.id as order_id, o.total::text as total, o.checkout_link_id as link_id, o.customer_record_id as customer_id,
           coalesce(o.social_thread_id, l.social_thread_id) as thread_id
    from orders o
    left join checkout_links l on l.id = o.checkout_link_id and l.tenant_id = o.tenant_id
    join social_threads t on t.id = coalesce(o.social_thread_id, l.social_thread_id) and t.tenant_id = o.tenant_id
    where o.voided_at is null and coalesce(o.order_state::text, 'open') <> 'cancelled'
      and (o.payment_state::text in ('paid', 'cod_due', 'pending_verification') or o.order_state::text = 'completed')
      and not exists (select 1 from deals d where d.order_id = o.id)
    order by o.created_at
    limit ${limit}
  `)) as unknown as Array<{ tenant_id: string; order_id: string; total: string; link_id: string | null; customer_id: string | null; thread_id: string }>;
  for (const row of placed) {
    if (late()) return out;
    if (row.customer_id) await linkThreadToCustomer(row.tenant_id, row.thread_id, row.customer_id);
    const deal = await getOrCreateActiveDeal(row.tenant_id, row.thread_id);
    if (!deal) {
      out.skipped += 1;
      continue;
    }
    const moved = await moveDeal(row.tenant_id, deal.id, "CLOSED_WON", {
      orderId: row.order_id,
      totalAmount: Number(row.total).toFixed(2),
      followupScheduledAt: null,
      ...(row.link_id ? { checkoutLinkId: row.link_id } : {}),
    });
    if (moved.ok && moved.changed) out.ordersPlaced += 1;
    else out.skipped += 1;
  }

  // 3. Delivered.
  // tenant-scope: system — cron over every shop; each row carries its own tenant id.
  const delivered = (await db.execute(sql`
    select d.tenant_id, d.id as deal_id
    from deals d
    join orders o on o.id = d.order_id and o.tenant_id = d.tenant_id
    where d.stage = 'CLOSED_WON' and o.voided_at is null and coalesce(o.order_state::text, 'open') <> 'cancelled'
      and (o.fulfillment_state::text = 'delivered' or o.order_state::text = 'completed')
    order by d.updated_at
    limit ${limit}
  `)) as unknown as Array<{ tenant_id: string; deal_id: string }>;
  for (const row of delivered) {
    if (late()) return out;
    const moved = await moveDeal(row.tenant_id, row.deal_id, "FULFILLED");
    if (moved.ok && moved.changed) out.delivered += 1;
    else out.skipped += 1;
  }

  // 4. Cancelled or voided after the deal was won.
  // tenant-scope: system — cron over every shop; each row carries its own tenant id.
  const cancelled = (await db.execute(sql`
    select d.tenant_id, d.id as deal_id, o.cancel_reason
    from deals d
    join orders o on o.id = d.order_id and o.tenant_id = d.tenant_id
    where d.stage in ('NEW_LEAD', 'INTERESTED', 'QUOTED', 'PAYMENT_PENDING', 'CLOSED_WON')
      and (o.voided_at is not null or o.order_state::text = 'cancelled')
    order by d.updated_at
    limit ${limit}
  `)) as unknown as Array<{ tenant_id: string; deal_id: string; cancel_reason: string | null }>;
  for (const row of cancelled) {
    if (late()) return out;
    const moved = await moveDeal(row.tenant_id, row.deal_id, "CLOSED_LOST", { lostReason: row.cancel_reason?.trim() ? `Order cancelled: ${row.cancel_reason.trim()}` : "Order cancelled" });
    if (moved.ok && moved.changed) out.cancelled += 1;
    else out.skipped += 1;
  }

  return out;
}

// ─── Inbox panel: one chat's deal, buyer and channels ─────────────────────────

export interface ThreadDealPanel {
  /** The deal being worked, else the chat's latest one, else a lead not saved yet (id null). */
  deal: {
    id: string | null;
    stage: DealStage;
    items: DealItem[];
    totalAmount: string;
    lostReason: string | null;
    orderId: string | null;
    orderNumber: string | null;
    followupScheduledAt: Date | null;
    updatedAt: Date | null;
  };
  /** The shop's record of this buyer, once the chat is tied to one. Totals count placed orders only. */
  customer: { id: string; name: string | null; phone: string; orderCount: number; lifetimeSpend: string; lastOrderAt: Date | null } | null;
  /** Every chat of this buyer, across channels. Empty until the chat is tied to a customer. */
  channels: CustomerChatIdentity[];
}

/** Everything the inbox shows beside a chat: where the sale stands and who the buyer is. Reads only. */
export async function getThreadDealPanel(tenantId: string, threadId: string): Promise<ThreadDealPanel | null> {
  const db = getDb();
  const [thread] = await db
    .select({ id: socialThreads.id, customerId: socialThreads.customerId, conversionStatus: socialThreads.conversionStatus })
    .from(socialThreads)
    .where(and(eq(socialThreads.id, threadId), eq(socialThreads.tenantId, tenantId)))
    .limit(1);
  if (!thread) return null;

  // The active deal sorts first, then the most recently touched.
  const [row] = await db
    .select()
    .from(deals)
    .where(and(eq(deals.tenantId, tenantId), eq(deals.socialThreadId, threadId)))
    .orderBy(sql`case when ${deals.stage} in ('NEW_LEAD', 'INTERESTED', 'QUOTED', 'PAYMENT_PENDING') then 0 else 1 end`, desc(deals.updatedAt))
    .limit(1);

  let orderNumber: string | null = null;
  if (row?.orderId) {
    const found = (await db.execute(sql`select order_number from orders where id = ${row.orderId} and tenant_id = ${tenantId} limit 1`)) as unknown as Array<{ order_number: string }>;
    orderNumber = found[0]?.order_number ?? null;
  }

  let customer: ThreadDealPanel["customer"] = null;
  let channels: CustomerChatIdentity[] = [];
  if (thread.customerId) {
    const [c] = await db
      .select({ id: customers.id, name: customers.name, phone: customers.phone, lastOrderAt: customers.lastOrderAt })
      .from(customers)
      .where(and(eq(customers.id, thread.customerId), eq(customers.tenantId, tenantId)))
      .limit(1);
    if (c) {
      const totals = (await db.execute(sql`
        select count(*)::int as order_count, coalesce(sum(o.total), 0)::text as lifetime_spend
        from orders o
        where o.tenant_id = ${tenantId} and o.customer_record_id = ${c.id}
          and o.voided_at is null and coalesce(o.order_state::text, 'open') <> 'cancelled'
          and (o.payment_state::text in ('paid', 'cod_due', 'pending_verification') or o.order_state::text = 'completed')
      `)) as unknown as Array<{ order_count: number; lifetime_spend: string }>;
      customer = { ...c, orderCount: Number(totals[0]?.order_count ?? 0), lifetimeSpend: Number(totals[0]?.lifetime_spend ?? 0).toFixed(2) };
      channels = await listCustomerChatIdentities(tenantId, c.id);
    }
  }

  return {
    deal: row
      ? { id: row.id, stage: row.stage, items: row.items ?? [], totalAmount: row.totalAmount, lostReason: row.lostReason, orderId: row.orderId, orderNumber, followupScheduledAt: row.followupScheduledAt, updatedAt: row.updatedAt }
      : { id: null, stage: stageForConversionStatus(thread.conversionStatus), items: [], totalAmount: "0.00", lostReason: null, orderId: null, orderNumber: null, followupScheduledAt: null, updatedAt: null },
    customer,
    channels,
  };
}

/**
 * How many orders the buyer in this chat has placed with the shop before, once the chat is tied
 * to a customer. The AI closer uses it to welcome a returning buyer. 0 when unknown.
 */
export async function getThreadBuyerOrderCount(tenantId: string, threadId: string): Promise<number> {
  const rows = (await getDb().execute(sql`
    select count(o.id)::int as orders
    from social_threads t
    join orders o on o.customer_record_id = t.customer_id and o.tenant_id = t.tenant_id
    where t.id = ${threadId} and t.tenant_id = ${tenantId} and t.customer_id is not null
      and o.voided_at is null and coalesce(o.order_state::text, 'open') <> 'cancelled'
      and (o.payment_state::text in ('paid', 'cod_due', 'pending_verification') or o.order_state::text = 'completed')
  `)) as unknown as Array<{ orders: number }>;
  return Number(rows[0]?.orders ?? 0);
}

/**
 * Move a chat's deal forward to Qualify or Quote as the conversation gets there: the buyer
 * asked about a real product (INTERESTED), or was given a delivery quote (QUOTED). Only ever
 * moves forward, never touches a deal already waiting for payment or beyond, and makes the
 * chat's deal if it has none. Returns the stage the deal is in afterwards, or null if the chat
 * is gone.
 */
export async function noteDealProgress(tenantId: string, threadId: string, to: "INTERESTED" | "QUOTED"): Promise<DealStage | null> {
  const deal = await getOrCreateActiveDeal(tenantId, threadId);
  if (!deal) return null;
  if (!canTransition(deal.stage, to) || deal.stage === to) return deal.stage;
  const moved = await moveDeal(tenantId, deal.id, to);
  return moved.ok ? moved.deal.stage : deal.stage;
}
