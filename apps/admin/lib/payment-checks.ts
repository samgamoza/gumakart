/**
 * Phase 35a (docs/PHASE-35-SPEC.md): the background payment-screenshot check.
 *
 * For each queued screenshot: fetch the image, read it with the vision model (copy only), compare the
 * reading with the order in code, store the result for the seller. It never confirms a payment.
 */
import { runPaymentProofRead } from "@gumakart/ai";
import {
  clearOldPaymentProofNames,
  clearOldStatementNames,
  comparePaymentProof,
  countPaymentProofChecksThisMonth,
  findProofReferenceUse,
  listQueuedPaymentProofChecks,
  markPaymentProofCheck,
  normalizeProofReference,
  parseProofTime,
  proofCheckMonthlyCap,
  readExifSoftware,
  recordAuditEvent,
  resolveTenantPaymentsSettings,
  savePaymentProofCheckResult,
  type PaymentProofReading,
  type ProofWallet,
  type QueuedProofCheck,
} from "@gumakart/db";
import { r2Get } from "./r2-uploads";

const MAX_BYTES = 6 * 1024 * 1024;
/** Each check is one vision call (~2–4 s); keep a run well inside the Worker's time. */
const PER_RUN = 8;

type Mime = "image/jpeg" | "image/png" | "image/webp";

function storefrontUrl(): string {
  return (process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "http://localhost:3010").replace(/\/$/, "");
}

export function sniffImage(b: Uint8Array): Mime | "heic" | null {
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 8) === "ftyp" && /^(heic|heix|mif1|msf1|hevc)$/.test(ascii(8, 12))) return "heic";
  return null;
}

/**
 * Where a stored proof can be read from. Only our own storage: R2/local `/uploads/payment-proofs/<shop>/…`
 * or a Vercel Blob URL under the same key — never an arbitrary URL (no fetching buyer-chosen hosts).
 */
export function proofSource(url: string, tenantSlug: string): { r2Key: string; fetchUrl: string } | { blobUrl: string } | null {
  const safeSlug = tenantSlug.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "shop";
  const prefix = `payment-proofs/${safeSlug}/`;
  if (url.startsWith(`/uploads/${prefix}`) && !url.includes("..")) {
    return { r2Key: url.slice("/uploads/".length), fetchUrl: `${storefrontUrl()}${url}` };
  }
  try {
    const u = new URL(url);
    if (u.protocol === "https:" && u.hostname.endsWith(".blob.vercel-storage.com") && u.pathname.startsWith(`/${prefix}`)) return { blobUrl: u.toString() };
  } catch {
    /* not a URL */
  }
  return null;
}

async function loadProofImage(url: string, tenantSlug: string): Promise<Uint8Array | null> {
  const src = proofSource(url, tenantSlug);
  if (!src) return null;
  if ("r2Key" in src) {
    const obj = await r2Get(src.r2Key);
    if (obj) return new Uint8Array(obj.body);
  }
  const res = await fetch("blobUrl" in src ? src.blobUrl : src.fetchUrl, { redirect: "error" });
  if (!res.ok) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  return buf;
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function asWallet(w: string): ProofWallet {
  return (["gcash", "maya", "bank", "instapay", "other", "unknown"] as const).includes(w as ProofWallet) ? (w as ProofWallet) : "unknown";
}

/** What the dev mock "reads" (only used when no vision key is set and mocks are allowed). */
function mockReadingFor(check: QueuedProofCheck, amountDue: number, gcashNumber?: string): Partial<PaymentProofReading> {
  const manilaNow = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 19);
  const digits = check.id.replace(/\D/g, "").padEnd(13, "7").slice(0, 13);
  return {
    wallet: "gcash",
    amount: amountDue,
    reference: digits,
    paidAt: manilaNow,
    recipientLast4: (gcashNumber ?? "").replace(/\D/g, "").slice(-4) || null,
    statusText: "Sent via GCash",
  };
}

export async function checkOneProof(check: QueuedProofCheck): Promise<"done" | "unreadable" | "skipped" | "failed"> {
  if (check.paymentState === "paid" || check.paymentState === "refunded") {
    await markPaymentProofCheck({ id: check.id, tenantId: check.tenantId, outcome: { skip: "already_paid" } });
    return "skipped";
  }
  const cap = proofCheckMonthlyCap(check.plan);
  if (cap !== null && (await countPaymentProofChecksThisMonth(check.tenantId)) >= cap) {
    await markPaymentProofCheck({ id: check.id, tenantId: check.tenantId, outcome: { skip: "monthly_cap" } });
    return "skipped";
  }

  const receiving = resolveTenantPaymentsSettings(check.settingsJson).receiving ?? {};
  const amountDue = Math.round((Number(check.total) - Number(check.giftCardAmount || 0)) * 100) / 100;
  const orderFacts = { orderNumber: check.orderNumber, amountDue, createdAt: check.orderCreatedAt, paymentMethod: check.paymentMethod };

  try {
    const bytes = await loadProofImage(check.proofUrl, check.tenantSlug);
    if (!bytes || bytes.length === 0 || bytes.length > MAX_BYTES) {
      await markPaymentProofCheck({ id: check.id, tenantId: check.tenantId, outcome: { skip: bytes ? "too_big" : "image_missing" } });
      return "skipped";
    }
    const mime = sniffImage(bytes);
    if (mime === "heic" || mime === null) {
      await savePaymentProofCheckResult({
        id: check.id,
        tenantId: check.tenantId,
        status: "unreadable",
        verdict: "unreadable",
        wallet: "unknown",
        amount: null,
        reference: null,
        paidAt: null,
        recipientName: null,
        recipientLast4: null,
        imageSoftware: null,
        flags: [
          {
            code: "unreadable",
            severity: "warn",
            text: mime === "heic" ? "This is an iPhone HEIC photo, which can't be read automatically. Check it yourself in your app." : "Couldn't read this image. Check it yourself in your app.",
          },
        ],
        model: "none",
      });
      return "unreadable";
    }

    const imageSoftware = mime === "image/jpeg" ? readExifSoftware(bytes) : null;
    const read = await runPaymentProofRead({
      imageBase64: toBase64(bytes),
      mimeType: mime,
      mock: mockReadingFor(check, amountDue, receiving.gcashNumber),
    });
    const reading: PaymentProofReading = {
      ...read.output,
      wallet: asWallet(read.output.wallet),
      reference: normalizeProofReference(read.output.reference),
    };
    const referenceUse = reading.reference
      ? await findProofReferenceUse({ tenantId: check.tenantId, orderId: check.orderId, wallet: reading.wallet, reference: reading.reference })
      : { sameShopOrderNumber: null, otherShop: false };
    const result = comparePaymentProof({ reading, order: orderFacts, receiving, referenceUse, imageSoftware });

    await savePaymentProofCheckResult({
      id: check.id,
      tenantId: check.tenantId,
      status: result.verdict === "unreadable" ? "unreadable" : "done",
      verdict: result.verdict,
      wallet: reading.wallet,
      amount: reading.amount,
      reference: reading.reference,
      paidAt: parseProofTime(reading.paidAt),
      recipientName: reading.recipientName,
      recipientLast4: reading.recipientLast4,
      imageSoftware,
      flags: result.flags,
      model: read.model,
    });
    await recordAuditEvent({
      tenantId: check.tenantId,
      actorLabel: "Payment check",
      action: "payment_proof.checked",
      entityType: "order",
      entityId: check.orderId,
      details: { verdict: result.verdict, flags: result.flags.map((f) => f.code), model: read.model },
    });
    return result.verdict === "unreadable" ? "unreadable" : "done";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/No vision AI key/i.test(message)) {
      await markPaymentProofCheck({ id: check.id, tenantId: check.tenantId, outcome: { skip: "no_ai_key" } });
      return "skipped";
    }
    console.error("[payment-checks]", check.id, message.slice(0, 300));
    await markPaymentProofCheck({ id: check.id, tenantId: check.tenantId, outcome: { failedAttempt: true, attempts: check.attempts } });
    return "failed";
  }
}

export async function runPaymentChecks(): Promise<{ checked: number; unreadable: number; skipped: number; failed: number; namesCleared: number }> {
  const queue = await listQueuedPaymentProofChecks(PER_RUN);
  const tally = { checked: 0, unreadable: 0, skipped: 0, failed: 0 };
  for (const check of queue) {
    const outcome = await checkOneProof(check);
    if (outcome === "done") tally.checked++;
    else tally[outcome]++;
  }
  // Retention: names read from receipts go after 180 days. Once an hour (minute :07) is plenty.
  // Phase 36a: the same sweep clears sender names on imported statement lines (GumaPay).
  const namesCleared = new Date().getUTCMinutes() === 7 ? (await clearOldPaymentProofNames()) + (await clearOldStatementNames()) : 0;
  return { ...tally, namesCleared };
}
