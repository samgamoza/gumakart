import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, isEmailRegistered, isPhoneRegistered, issueEmailCode, phoneCodeKey } from "@gumakart/auth";
import { clientIpFrom, rateLimit } from "@gumakart/services";
import { deliverEmailCode } from "@/lib/email-code-mailer";
import { deliverSmsCode, smsSignInAvailable } from "@/lib/sms-code-sender";

const schema = z
  .object({ email: z.string().trim().email("Enter a valid email address.").max(255).optional(), phone: z.string().trim().max(20).optional() })
  .refine((b) => Boolean(b.email) !== Boolean(b.phone), { message: "Enter your mobile number or email." });

const tooMany = (error: string, retryAfterSeconds: number) =>
  NextResponse.json({ ok: false, error }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } });

/**
 * Sign in without a password: text or email a 6-digit code to an existing account. The answer says
 * plainly when there's no account (sign-up already does), so a seller isn't left waiting for a code.
 */
export async function POST(request: Request) {
  try {
    const ip = clientIpFrom(request);
    const byIp = await rateLimit(`login-code-ip:${ip}`, { limit: 10, windowSeconds: 3600 });
    if (!byIp.allowed) return tooMany("Too many attempts from this connection. Try again later.", byIp.retryAfterSeconds);
    const body = schema.parse(await request.json());

    if (body.phone) {
      if (!smsSignInAvailable()) {
        return NextResponse.json({ ok: false, error: "Text codes aren't available yet. Use your email or Google.", code: "SMS_UNAVAILABLE" }, { status: 503 });
      }
      const key = phoneCodeKey(body.phone);
      if (!key) return NextResponse.json({ ok: false, error: "Enter a PH mobile number like 0917 123 4567.", code: "INVALID_PHONE" }, { status: 400 });
      const byPhone = await rateLimit(`login-sms-phone:${key}`, { limit: 4, windowSeconds: 3600 });
      if (!byPhone.allowed) return tooMany("Too many codes sent to this number. Try again later.", byPhone.retryAfterSeconds);
      if (!(await isPhoneRegistered(body.phone))) {
        return NextResponse.json({ ok: false, error: "No shop uses this mobile number yet. Sign up instead.", code: "USER_NOT_FOUND" }, { status: 404 });
      }
      const { code, expiresInSeconds } = await issueEmailCode(key, "login");
      const delivery = await deliverSmsCode(key.slice(4), code, "login");
      if (!delivery.ok) return NextResponse.json({ ok: false, error: delivery.error, code: "SMS_SEND_FAILED" }, { status: 503 });
      return NextResponse.json({ ok: true, expiresInSeconds, ...(delivery.devCode ? { devCode: delivery.devCode } : {}) });
    }

    const email = body.email!;
    const byEmail = await rateLimit(`login-code-email:${email.toLowerCase()}`, { limit: 5, windowSeconds: 3600 });
    if (!byEmail.allowed) return tooMany("Too many codes sent to this email. Try again later.", byEmail.retryAfterSeconds);
    if (!(await isEmailRegistered(email))) {
      return NextResponse.json({ ok: false, error: "No shop uses this email yet. Sign up instead.", code: "USER_NOT_FOUND" }, { status: 404 });
    }
    const { code, expiresInSeconds } = await issueEmailCode(email, "login");
    const delivery = await deliverEmailCode(email, code, "login");
    if (!delivery.ok) return NextResponse.json({ ok: false, error: delivery.error, code: "EMAIL_SEND_FAILED" }, { status: 503 });
    return NextResponse.json({ ok: true, expiresInSeconds, ...(delivery.devCode ? { devCode: delivery.devCode } : {}) });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: 429 });
    if (error instanceof z.ZodError) {
      return NextResponse.json({ ok: false, error: error.errors[0]?.message ?? "Invalid input", code: "VALIDATION" }, { status: 400 });
    }
    console.error("[auth/login/code/start]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}
