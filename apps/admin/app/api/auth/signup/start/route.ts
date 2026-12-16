import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, isEmailRegistered, isPhoneRegistered, issueEmailCode, phoneCodeKey, validatePasswordStrength } from "@gumakart/auth";
import { clientIpFrom, rateLimit } from "@gumakart/services";
import { deliverEmailCode } from "@/lib/email-code-mailer";
import { deliverSmsCode, smsSignInAvailable } from "@/lib/sms-code-sender";

/** Either an email or a PH mobile number. Name and password are no longer asked here (older clients may still send them). */
const schema = z
  .object({
    email: z.string().trim().email("Enter a valid email address.").max(255).optional(),
    phone: z.string().trim().max(20).optional(),
    password: z.string().max(200).optional(),
    displayName: z.string().trim().max(100).optional(),
  })
  .refine((b) => Boolean(b.email) !== Boolean(b.phone), { message: "Enter a mobile number or an email." });

const tooMany = (error: string, retryAfterSeconds: number) =>
  NextResponse.json({ ok: false, error }, { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } });

/** Step 1 of signup: text or email a 6-digit code. Creates nothing yet. */
export async function POST(request: Request) {
  try {
    const ip = clientIpFrom(request);
    const byIp = await rateLimit(`signup-code-ip:${ip}`, { limit: 8, windowSeconds: 3600 });
    if (!byIp.allowed) return tooMany("Too many attempts from this connection. Try again later.", byIp.retryAfterSeconds);

    const body = schema.parse(await request.json());
    if (body.password) {
      const strength = validatePasswordStrength(body.password);
      if (!strength.ok) return NextResponse.json({ ok: false, error: strength.reason, code: "WEAK_PASSWORD" }, { status: 400 });
    }

    if (body.phone) {
      if (!smsSignInAvailable()) {
        return NextResponse.json({ ok: false, error: "Text codes aren't available yet. Use email or Google for now.", code: "SMS_UNAVAILABLE" }, { status: 503 });
      }
      const key = phoneCodeKey(body.phone);
      if (!key) {
        return NextResponse.json({ ok: false, error: "Enter a PH mobile number like 0917 123 4567.", code: "INVALID_PHONE" }, { status: 400 });
      }
      // Texts cost money: fewer per connection and per number than emails.
      const smsByIp = await rateLimit(`signup-sms-ip:${ip}`, { limit: 5, windowSeconds: 3600 });
      if (!smsByIp.allowed) return tooMany("Too many texts from this connection. Try again later, or use email.", smsByIp.retryAfterSeconds);
      const byPhone = await rateLimit(`signup-sms-phone:${key}`, { limit: 3, windowSeconds: 3600 });
      if (!byPhone.allowed) return tooMany("Too many codes sent to this number. Try again later.", byPhone.retryAfterSeconds);
      if (await isPhoneRegistered(body.phone)) {
        return NextResponse.json(
          { ok: false, error: "An account with this mobile number already exists. Sign in instead.", code: "PHONE_TAKEN" },
          { status: 409 }
        );
      }
      const { code, expiresInSeconds } = await issueEmailCode(key, "signup");
      const delivery = await deliverSmsCode(key.slice(4), code, "signup");
      if (!delivery.ok) return NextResponse.json({ ok: false, error: delivery.error, code: "SMS_SEND_FAILED" }, { status: 503 });
      return NextResponse.json({ ok: true, expiresInSeconds, ...(delivery.devCode ? { devCode: delivery.devCode } : {}) });
    }

    const email = body.email!;
    const byEmail = await rateLimit(`signup-code-email:${email.toLowerCase()}`, { limit: 5, windowSeconds: 3600 });
    if (!byEmail.allowed) return tooMany("Too many codes sent to this email. Try again later.", byEmail.retryAfterSeconds);

    if (await isEmailRegistered(email)) {
      return NextResponse.json(
        { ok: false, error: "An account with this email already exists. Sign in instead.", code: "EMAIL_TAKEN" },
        { status: 409 }
      );
    }

    const { code, expiresInSeconds } = await issueEmailCode(email, "signup");
    const delivery = await deliverEmailCode(email, code, "signup");
    if (!delivery.ok) {
      return NextResponse.json({ ok: false, error: delivery.error, code: "EMAIL_SEND_FAILED" }, { status: 503 });
    }

    return NextResponse.json({ ok: true, expiresInSeconds, ...(delivery.devCode ? { devCode: delivery.devCode } : {}) });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: 429 });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ ok: false, error: error.errors[0]?.message ?? "Invalid input", code: "VALIDATION" }, { status: 400 });
    }
    console.error("[auth/signup/start]", error);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}
