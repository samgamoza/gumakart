import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, loginWithCode, phoneCodeKey, verifyEmailCode } from "@gumakart/auth";
import { recordAuditEvent, resolveSellerHomePath } from "@gumakart/db";
import { homeFor, shopRoleOf } from "@gumakart/db/staff-permissions";
import { clientIpFrom, rateLimit } from "@gumakart/services";
import { signInJson } from "@/lib/two-factor-sign-in";

const schema = z
  .object({
    email: z.string().trim().email().optional(),
    phone: z.string().trim().max(20).optional(),
    code: z.string().trim().min(6).max(12),
  })
  .refine((b) => Boolean(b.email) !== Boolean(b.phone));

/** Swap a correct texted or emailed code for a session (or the two-step prompt, for accounts that use it). */
export async function POST(request: Request) {
  try {
    const limited = await rateLimit(`login-code-verify:${clientIpFrom(request)}`, { limit: 20, windowSeconds: 600 });
    if (!limited.allowed) {
      return NextResponse.json(
        { ok: false, error: "Too many attempts. Try again in a few minutes." },
        { status: 429, headers: { "Retry-After": String(limited.retryAfterSeconds) } }
      );
    }
    const body = schema.parse(await request.json());
    const key = body.phone ? phoneCodeKey(body.phone) : body.email!;
    if (!key) return NextResponse.json({ ok: false, error: "Enter a PH mobile number like 0917 123 4567.", code: "INVALID_PHONE" }, { status: 400 });
    // The code is checked (and spent) first; only then is the account looked up.
    await verifyEmailCode(key, "login", body.code);
    const { user, sessionToken } = await loginWithCode(body.phone ? { phone: body.phone } : { email: body.email! });
    await recordAuditEvent({
      tenantId: user.tenantId ?? null,
      actorId: user.userId,
      actorLabel: user.email || user.displayName,
      action: "auth.login",
      entityType: "user",
      entityId: user.userId,
      details: { ip: clientIpFrom(request), role: user.role, method: body.phone ? "sms_code" : "email_code" },
    });

    const shopRole = shopRoleOf(user);
    const redirectTo =
      user.role === "partner"
        ? "/partner"
        : shopRole && shopRole !== "owner"
          ? homeFor(shopRole)
          : await resolveSellerHomePath({ tenantId: user.tenantId, emailVerified: true, preferLaunchWhenUnverified: true });
    return signInJson(user, sessionToken, { user, redirectTo });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: 401 });
    if (error instanceof z.ZodError) return NextResponse.json({ ok: false, error: "Enter the 6-digit code we sent you.", code: "VALIDATION" }, { status: 400 });
    console.error("[auth/login/code/verify]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}
