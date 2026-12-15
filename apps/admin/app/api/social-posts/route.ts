import { NextResponse } from "next/server";
import { createPublishDraft, listPublishPosts, listSocialAccounts } from "@gumakart/db";
import { metaMode } from "@gumakart/services";
import { assertCan, requireTenantSession } from "@/lib/api-auth";
import { recordActivity } from "@/lib/activity";
import { postApiError, validateDraft } from "@/lib/social-posts-api";

/** Studio auto-posting: the shop's posts and the accounts it can post to. */
export async function GET() {
  try {
    const session = await requireTenantSession();
    assertCan(session, "marketing.manage");
    const [posts, accounts] = await Promise.all([listPublishPosts(session.tenantId), listSocialAccounts(session.tenantId)]);
    return NextResponse.json({
      ok: true,
      mode: metaMode(),
      posts,
      accounts: accounts
        .filter((a) => a.platform === "messenger" || a.platform === "instagram")
        .map((a) => ({ id: a.id, name: a.name, platform: a.platform, status: a.status })),
    });
  } catch (error) {
    return postApiError(error, "list");
  }
}

/** New post: always starts as an unapproved draft. */
export async function POST(request: Request) {
  try {
    const session = await requireTenantSession();
    assertCan(session, "marketing.manage");
    const input = await validateDraft(session.tenantId, await request.json());
    const post = await createPublishDraft(session.tenantId, input);
    await recordActivity(session, {
      action: "post.drafted",
      entityType: "content_queue",
      entityId: post.id,
      summary: `Drafted a ${input.platform} post`,
    });
    return NextResponse.json({ ok: true, post }, { status: 201 });
  } catch (error) {
    return postApiError(error, "create");
  }
}
