import { NextResponse } from "next/server";
import { z } from "zod";
import { approvePublishPost, checkScheduleTime } from "@gumakart/db";
import { assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { MUTATION_ERROR, postApiError } from "@/lib/social-posts-api";

type Ctx = { params: Promise<{ postId: string }> };
const schema = z.object({ at: z.string().datetime({ offset: true }).nullable() });

/**
 * Human-led: a signed-in person from the shop approves this exact post, optionally with a time.
 * Guma support staff working inside a shop can't approve on the seller's behalf.
 */
export async function POST(request: Request, { params }: Ctx) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "marketing.manage");
    if (session.supportAccess) {
      return NextResponse.json({ ok: false, error: "Only someone from the shop can approve a post." }, { status: 403 });
    }
    const { postId } = await params;
    const { at } = schema.parse(await request.json());
    const when = at ? new Date(at) : null;
    if (when) {
      const problem = checkScheduleTime(when);
      if (problem) {
        return NextResponse.json(
          { ok: false, error: problem === "too_soon" ? "Pick a time at least 2 minutes from now." : "Pick a time within the next 60 days." },
          { status: 400 }
        );
      }
    }
    const res = await approvePublishPost(session.tenantId, postId, { userId: session.userId, at: when });
    if (!res.ok) return NextResponse.json({ ok: false, error: MUTATION_ERROR[res.reason].error }, { status: MUTATION_ERROR[res.reason].status });
    await recordActivity(session, {
      action: when ? "post.scheduled" : "post.approved",
      entityType: "content_queue",
      entityId: postId,
      summary: when ? `Approved and scheduled a post for ${when.toISOString()}` : "Approved a post",
    });
    return NextResponse.json({ ok: true, post: res.post });
  } catch (error) {
    return postApiError(error, "approve");
  }
}
