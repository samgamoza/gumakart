import { NextResponse } from "next/server";
import { InboxError } from "@gumakart/db";
import { ApiAuthError } from "@/lib/api-auth";

/** Phase 13 helpers shared by the inbox and channel routes. */

// Chat links are built in @gumakart/chat-runner so admin and the GumaChat engine send the same ones.
export { checkoutLinkShareUrl, productShareUrl, publicImageUrl, shopShareUrl } from "@gumakart/chat-runner";

export function channelFail(error: unknown, label: string): NextResponse {
  if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: error.status });
  if (error instanceof InboxError) {
    const status = error.code === "NOT_FOUND" ? 404 : error.code === "TAKEN" ? 409 : 400;
    return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status });
  }
  if (error && typeof error === "object" && (error as { name?: string }).name === "ZodError") {
    const issues = (error as { errors?: Array<{ message: string }> }).errors;
    return NextResponse.json({ ok: false, error: issues?.[0]?.message ?? "Check the details." }, { status: 400 });
  }
  if (error && typeof error === "object" && (error as { name?: string }).name === "MarketplaceError") {
    return NextResponse.json({ ok: false, error: (error as Error).message }, { status: 400 });
  }
  console.error(`[channels] ${label}`, error);
  return NextResponse.json({ ok: false, error: "Something went wrong. Try again." }, { status: 500 });
}
