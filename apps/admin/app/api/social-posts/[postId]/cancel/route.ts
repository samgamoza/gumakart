import { NextResponse } from "next/server";
import { cancelPublishPost } from "@gumakart/db";
import { assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { MUTATION_ERROR, postApiError } from "@/lib/social-posts-api";

type Ctx = { params: Promise<{ postId: string }> };

export async function POST(_request: Request, { params }: Ctx) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "marketing.manage");
    const { postId } = await params;
    const res = await cancelPublishPost(session.tenantId, postId);
    if (!res.ok) return NextResponse.json({ ok: false, error: MUTATION_ERROR[res.reason].error }, { status: MUTATION_ERROR[res.reason].status });
    await recordActivity(session, {
      action: "post.cancelled",
      entityType: "content_queue",
      entityId: postId,
      summary: "Cancelled a post",
    });
    return NextResponse.json({ ok: true, post: res.post });
  } catch (error) {
    return postApiError(error, "cancel");
  }
}
