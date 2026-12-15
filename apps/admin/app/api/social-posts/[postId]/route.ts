import { NextResponse } from "next/server";
import { updatePublishDraft } from "@gumakart/db";
import { assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { MUTATION_ERROR, postApiError, validateDraft } from "@/lib/social-posts-api";

type Ctx = { params: Promise<{ postId: string }> };

/** Edit a post. Any edit removes the approval (and the scheduled time). */
export async function PATCH(request: Request, { params }: Ctx) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "marketing.manage");
    const { postId } = await params;
    const input = await validateDraft(session.tenantId, await request.json());
    const res = await updatePublishDraft(session.tenantId, postId, input);
    if (!res.ok) return NextResponse.json({ ok: false, error: MUTATION_ERROR[res.reason].error }, { status: MUTATION_ERROR[res.reason].status });
    await recordActivity(session, {
      action: "post.edited",
      entityType: "content_queue",
      entityId: postId,
      summary: "Edited a post (approval removed)",
    });
    return NextResponse.json({ ok: true, post: res.post });
  } catch (error) {
    return postApiError(error, "edit");
  }
}
