import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getOrderForTracking,
  getTenantIdBySlug,
  queuePaymentProofCheck,
  submitManualPaymentReference,
} from "@gumakart/db";
import { clientIpFrom, rateLimit } from "@gumakart/services";
import { isPaymentProofUrlForOrder } from "@/lib/payment-proof-uploads";

const schema = z
  .object({
    tenantSlug: z.string().min(1),
    orderNumber: z.string().min(1),
    accessToken: z.string().max(128).optional().default(""),
    reference: z.string().trim().max(120).optional().default(""),
    proofUrl: z
      .string()
      .max(800)
      .optional()
      .or(z.literal(""))
      .transform((v) => v || ""),
  })
  .superRefine((val, ctx) => {
    const hasRef = val.reference.trim().length >= 4;
    const hasProof =
      val.proofUrl.startsWith("http") || val.proofUrl.startsWith("/uploads/payment-proofs/");
    if (!hasRef && !hasProof) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide a reference number or payment screenshot.",
        path: ["reference"],
      });
    }
    if (
      val.proofUrl &&
      !val.proofUrl.startsWith("http") &&
      !val.proofUrl.startsWith("/uploads/payment-proofs/")
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Invalid proof URL.",
        path: ["proofUrl"],
      });
    }
  });

/** Buyer submits GCash/Maya/bank reference and/or screenshot after direct transfer. */
export async function POST(request: Request) {
  try {
    const limited = await rateLimit(`pay-ref:${clientIpFrom(request)}`, {
      limit: 10,
      windowSeconds: 60,
    });
    if (!limited.allowed) {
      return NextResponse.json({ ok: false, error: "Too many attempts." }, { status: 429 });
    }

    const body = schema.parse(await request.json());
    // Only the buyer holding the order link may submit a payment reference.
    const order = await getOrderForTracking(body.tenantSlug, body.orderNumber, body.accessToken);
    if (!order) {
      return NextResponse.json(
        { ok: false, error: "Open this order from the link in your SMS, then try again." },
        { status: 404 }
      );
    }
    if (body.proofUrl && !isPaymentProofUrlForOrder(body.proofUrl, body.tenantSlug, order.orderNumber)) {
      return NextResponse.json({ ok: false, error: "Upload the screenshot again." }, { status: 400 });
    }

    const tenantId = await getTenantIdBySlug(body.tenantSlug);
    if (!tenantId) {
      return NextResponse.json({ ok: false, error: "Shop not found." }, { status: 404 });
    }

    const reference =
      body.reference.trim().length >= 4
        ? body.reference.trim()
        : `screenshot-${order.orderNumber}`;

    const result = await submitManualPaymentReference({
      tenantId,
      orderId: order.orderId,
      reference,
      proofUrl: body.proofUrl || null,
    });

    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
    }

    // Phase 35a: the seller's automatic payment check runs in the background (admin cron payment-checks).
    if (body.proofUrl) {
      await queuePaymentProofCheck({ tenantId, orderId: order.orderId, proofUrl: body.proofUrl }).catch((error) =>
        console.error("[payment-reference] could not queue payment check", error)
      );
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { ok: false, error: error.errors[0]?.message ?? "Invalid data." },
        { status: 400 }
      );
    }
    console.error("[payment-reference]", error);
    return NextResponse.json({ ok: false, error: "Could not save reference." }, { status: 500 });
  }
}
