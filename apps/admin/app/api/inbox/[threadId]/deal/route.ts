import { NextResponse } from "next/server";
import { z } from "zod";
import {
  STAGE_LABELS,
  WORKFLOW_STEPS,
  getOrCreateActiveDeal,
  getThreadDealPanel,
  isActiveDealStage,
  linkThreadToCustomerByPhone,
  moveDeal,
  stepForStage,
  type ThreadDealPanel,
} from "@gumakart/db";
import { requireTenantSession } from "@/lib/api-auth";
import { channelFail } from "@/lib/channels";

/**
 * GumaChat pipeline in the inbox (migration 0055): where this chat's sale stands, and who the
 * buyer is across channels. Stages follow the shop's links and orders on their own (the
 * two-minute chat job); the seller can mark a sale lost, reopen it, or add the buyer's number.
 */

function shape(panel: ThreadDealPanel) {
  const step = stepForStage(panel.deal.stage);
  return {
    ok: true,
    steps: WORKFLOW_STEPS.map((s) => ({ number: s.number, label: s.label, outcome: s.outcome })),
    deal: {
      id: panel.deal.id,
      stage: panel.deal.stage,
      stageLabel: STAGE_LABELS[panel.deal.stage],
      /** 1 to 6 on the loop, null for a lost sale. */
      stepNumber: step?.number ?? null,
      items: panel.deal.items.map((i) => ({ title: i.title, quantity: i.quantity, unitPrice: Number(i.unitPrice) })),
      total: Number(panel.deal.totalAmount),
      lostReason: panel.deal.lostReason,
      orderNumber: panel.deal.orderNumber,
      canMarkLost: panel.deal.stage !== "CLOSED_LOST" && panel.deal.stage !== "FULFILLED" && panel.deal.stage !== "CLOSED_WON",
      canReopen: panel.deal.stage === "CLOSED_LOST" && panel.deal.id !== null,
    },
    customer: panel.customer
      ? {
          id: panel.customer.id,
          name: panel.customer.name,
          phone: panel.customer.phone,
          orderCount: panel.customer.orderCount,
          lifetimeSpend: Number(panel.customer.lifetimeSpend),
          lastOrderAt: panel.customer.lastOrderAt?.toISOString() ?? null,
        }
      : null,
    channels: panel.channels.map((c) => ({ threadId: c.threadId, platform: c.platform, buyerName: c.buyerName })),
  };
}

const notFound = () => NextResponse.json({ ok: false, error: "Chat not found." }, { status: 404 });

export async function GET(_request: Request, { params }: { params: Promise<{ threadId: string }> }) {
  try {
    const session = await requireTenantSession();
    const { threadId } = await params;
    z.string().uuid().parse(threadId);
    const panel = await getThreadDealPanel(session.tenantId, threadId);
    return panel ? NextResponse.json(shape(panel)) : notFound();
  } catch (error) {
    return channelFail(error, "inbox deal");
  }
}

const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("lost"), reason: z.string().trim().max(200).optional() }),
  z.object({ action: z.literal("reopen") }),
  z.object({ action: z.literal("link_phone"), phone: z.string().trim().min(7, "Enter the buyer's mobile number.").max(24), name: z.string().trim().max(255).optional() }),
]);

export async function PATCH(request: Request, { params }: { params: Promise<{ threadId: string }> }) {
  try {
    const session = await requireTenantSession();
    const { threadId } = await params;
    z.string().uuid().parse(threadId);
    const body = patchSchema.parse(await request.json());
    const fail = (error: string, status = 409) => NextResponse.json({ ok: false, error }, { status });

    const before = await getThreadDealPanel(session.tenantId, threadId);
    if (!before) return notFound();

    if (body.action === "link_phone") {
      const linked = await linkThreadToCustomerByPhone(session.tenantId, threadId, { phone: body.phone, name: body.name });
      if (linked.status === "invalid_phone") return fail("That doesn't look like a mobile number. Try 09XX XXX XXXX.", 400);
      if (linked.status === "conflict") return fail("This chat is already tied to another customer.");
      if (linked.status === "not_found") return notFound();
    } else if (body.action === "lost") {
      if (before.deal.stage === "CLOSED_LOST") return fail("This sale is already marked lost.");
      // An ordered or delivered sale is undone through the order, which then marks the deal lost.
      if (!isActiveDealStage(before.deal.stage)) return fail("This sale already has an order. Cancel the order instead.");
      const deal = await getOrCreateActiveDeal(session.tenantId, threadId);
      if (!deal) return notFound();
      const moved = await moveDeal(session.tenantId, deal.id, "CLOSED_LOST", { lostReason: body.reason || null });
      if (!moved.ok) return fail("This sale can't be marked lost right now.");
    } else {
      if (before.deal.stage !== "CLOSED_LOST" || !before.deal.id) return fail("Only a lost sale can be reopened.");
      const moved = await moveDeal(session.tenantId, before.deal.id, "NEW_LEAD");
      if (!moved.ok) return fail(moved.reason === "active_deal_exists" ? "This chat already has a sale in progress." : "This sale can't be reopened right now.");
    }

    const after = await getThreadDealPanel(session.tenantId, threadId);
    return after ? NextResponse.json(shape(after)) : notFound();
  } catch (error) {
    return channelFail(error, "inbox deal");
  }
}
