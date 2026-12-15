import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import {
  DRAFT_PROBLEM_TEXT,
  assertPostAccount,
  checkDraft,
  getProductForTenant,
  type PublishDraftInput,
} from "@gumakart/db";
import { ApiAuthError } from "@/lib/api-auth";
import { assertMediaOwned, StudioInputError } from "@/lib/marketing-studio";

/** Studio auto-posting: request shape shared by create and edit. */
export const postDraftSchema = z.object({
  socialAccountId: z.string().uuid(),
  platform: z.enum(["facebook", "instagram"]),
  kind: z.enum(["text", "photo", "carousel", "video", "reel"]),
  caption: z.string().trim().max(5000),
  mediaUrls: z.array(z.string().trim().min(1).max(2000)).max(10).default([]),
  linkUrl: z.string().trim().url().max(400).nullable().optional(),
  productIds: z.array(z.string().uuid()).max(10).default([]),
});

/** Checks ownership (account, media, products) and platform rules; throws StudioInputError with a seller-facing message. */
export async function validateDraft(tenantId: string, raw: unknown): Promise<PublishDraftInput> {
  const body = postDraftSchema.parse(raw);
  const problems = checkDraft({
    platform: body.platform,
    kind: body.kind,
    caption: body.caption,
    mediaUrls: body.mediaUrls,
    linkUrl: body.linkUrl ?? null,
  });
  if (problems.length) throw new StudioInputError(problems.map((p) => DRAFT_PROBLEM_TEXT[p]).join(" "));
  if (!(await assertPostAccount(tenantId, body.socialAccountId, body.platform))) {
    throw new StudioInputError(body.platform === "instagram" ? "Pick a connected Instagram account." : "Pick a connected Facebook Page.");
  }
  assertMediaOwned(tenantId, body.mediaUrls);
  for (const id of body.productIds) {
    if (!(await getProductForTenant(tenantId, id))) throw new StudioInputError("One of the products isn't in your shop.");
  }
  return { ...body, linkUrl: body.linkUrl ?? null };
}

export function postApiError(error: unknown, label: string): NextResponse {
  if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  if (error instanceof StudioInputError) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  if (error instanceof ZodError) return NextResponse.json({ ok: false, error: "Check the post details and try again." }, { status: 400 });
  console.error(`[social-posts ${label}]`, error);
  return NextResponse.json({ ok: false, error: "Something went wrong. Try again." }, { status: 500 });
}

export const MUTATION_ERROR: Record<"not_found" | "locked" | "bad_transition", { status: number; error: string }> = {
  not_found: { status: 404, error: "Post not found." },
  locked: { status: 409, error: "This post is publishing or already live, so it can't be changed." },
  bad_transition: { status: 409, error: "This post changed in the meantime. Refresh and try again." },
};
