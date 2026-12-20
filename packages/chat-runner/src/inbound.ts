import { findSocialAccountByExternal, recordSocialMessage, type SocialPlatform } from "@gumakart/db";
import { getMetaProfileName, openToken, type MetaInboundEvent, type WhatsAppInboundEvent } from "@gumakart/services";
import { handleReviewReply, type ReviewReplyDeps } from "./review-reply";
import { CLOSER_DEBOUNCE_MS, handleCloserPostback, isCloserPostback, notifySeller, runCloserForThread, type CloserOutcome } from "./social-automation";

/**
 * GumaChat engine slice 3: one buyer message, from either webhook, in two steps.
 *
 *  1. saveInboundMessage: the same save as admin's webhook routes (apps/admin/app/api/webhooks/*):
 *     record it (repeats ignored), fetch a Messenger / Instagram buyer's name on their first
 *     message, and notify the seller. Returns the job for step 2, or null when there is nothing to
 *     answer (a repeat, an echo of the Page's own message, or no shop for the account).
 *  2. answerInboundMessage: what admin runs after the response: a tapped closer button, else the
 *     review answer, else the AI closer (same debounce and lock, `closer:<threadId>`).
 *
 * Admin's routes still run their own copy of this; slice 6 removes it once every shop is on the engine.
 */

/** Both webhook shapes, as one. */
export interface InboundMessage {
  platform: SocialPlatform;
  /** Page id, Instagram account id, or WhatsApp phone_number_id. */
  accountExternalId: string;
  /** PSID / IGSID / WhatsApp id. For echoes, the recipient. */
  userId: string;
  messageId: string;
  text: string;
  kind: "text" | "image" | "other";
  at: Date;
  echo: boolean;
  /** WhatsApp gives the buyer's name with each message. */
  buyerName: string | null;
  /** Messenger / Instagram attachments (Meta CDN). */
  attachments: Array<{ type: string; url: string | null }>;
  /** Tapped button: Messenger postback payload, or WhatsApp button id. */
  buttonPayload: string | null;
  /** WhatsApp photo media id. */
  waMediaId: string | null;
}

export function fromMetaEvent(e: MetaInboundEvent): InboundMessage {
  return {
    platform: e.platform,
    accountExternalId: e.accountExternalId,
    userId: e.userId,
    messageId: e.messageId,
    text: e.text,
    kind: e.kind,
    at: e.at,
    echo: e.echo,
    buyerName: null,
    attachments: e.attachments,
    buttonPayload: e.postbackPayload ?? null,
    waMediaId: null,
  };
}

export function fromWhatsAppEvent(e: WhatsAppInboundEvent): InboundMessage {
  return {
    platform: "whatsapp",
    accountExternalId: e.phoneNumberId,
    userId: e.waId,
    messageId: e.messageId,
    text: e.text,
    kind: e.kind,
    at: e.at,
    echo: false,
    buyerName: e.name,
    attachments: [],
    buttonPayload: e.buttonId ?? null,
    waMediaId: e.mediaId ?? null,
  };
}

/** What step 2 needs. Small and JSON-safe, so it can travel on a queue. */
export interface InboundJob {
  v: 1;
  tenantId: string;
  threadId: string;
  accountId: string;
  platform: SocialPlatform;
  /** The buyer: who replies go to. */
  recipientId: string;
  messageId: string;
  text: string;
  imageUrls: string[];
  buttonPayload: string | null;
  waMediaId: string | null;
  /** When the buyer sent it (ISO), to measure time to reply. */
  at: string;
}

/** The shop that connected this Page / account / number, or null. */
export async function findInboundAccount(m: Pick<InboundMessage, "platform" | "accountExternalId">) {
  return findSocialAccountByExternal(m.platform, m.accountExternalId);
}

type Account = NonNullable<Awaited<ReturnType<typeof findSocialAccountByExternal>>>;

function messagePayload(m: InboundMessage): Record<string, unknown> | null {
  if (m.platform === "whatsapp") {
    if (!m.buttonPayload && !m.waMediaId) return null;
    return { ...(m.buttonPayload ? { buttonId: m.buttonPayload } : {}), ...(m.waMediaId ? { mediaId: m.waMediaId } : {}) };
  }
  return m.attachments.length ? { attachments: m.attachments } : null;
}

const PUSH_TITLE: Record<SocialPlatform, string> = {
  messenger: "New Messenger message",
  instagram: "New Instagram message",
  whatsapp: "New WhatsApp message",
};

export async function saveInboundMessage(account: Account, m: InboundMessage): Promise<InboundJob | null> {
  const ref = { id: account.id, tenantId: account.tenantId, platform: account.platform };
  const result = await recordSocialMessage({
    account: ref,
    userId: m.userId,
    messageId: m.messageId,
    text: m.text,
    kind: m.kind,
    payload: messagePayload(m),
    at: m.at,
    echo: m.echo,
    ...(m.buyerName ? { buyerName: m.buyerName } : {}),
  });
  if (!result.created || m.echo) return null;

  if (result.isNewThread && m.platform !== "whatsapp") {
    // First message from this buyer: fetch their name (best effort), as admin does.
    try {
      const token = await openToken(account.accessTokenSealed);
      const name = token ? await getMetaProfileName(m.platform, m.userId, token) : null;
      if (name) {
        await recordSocialMessage({ account: ref, userId: m.userId, messageId: m.messageId, text: m.text, kind: m.kind, at: m.at, buyerName: name });
      }
    } catch (error) {
      console.error("[chat-runner] buyer name lookup failed", error instanceof Error ? error.message : error);
    }
  }

  await notifySeller(account.tenantId, {
    title: PUSH_TITLE[m.platform],
    body: m.text.slice(0, 120) || "Sent an attachment",
    url: `/inbox?t=${result.threadId}`,
    tag: `chat-${result.threadId}`,
  });

  return {
    v: 1,
    tenantId: account.tenantId,
    threadId: result.threadId,
    accountId: account.id,
    platform: m.platform,
    recipientId: m.userId,
    messageId: m.messageId,
    text: m.text,
    imageUrls: m.attachments.filter((a) => a.type === "image" && a.url).map((a) => a.url!),
    buttonPayload: m.buttonPayload,
    waMediaId: m.waMediaId,
    at: m.at.toISOString(),
  };
}

export type InboundAnswer = { handledBy: "button" | "review" | "closer"; outcome?: CloserOutcome };

export interface AnswerOptions extends ReviewReplyDeps {
  /** Wait for the buyer to finish typing before the closer answers. Default: admin's 3 seconds. */
  debounceMs?: number;
}

export async function answerInboundMessage(job: InboundJob, opts: AnswerOptions = {}): Promise<InboundAnswer> {
  const { tenantId, threadId } = job;
  if (isCloserPostback(job.buttonPayload)) {
    return { handledBy: "button", outcome: await handleCloserPostback({ tenantId, threadId, payload: job.buttonPayload! }) };
  }
  const reviewed = await handleReviewReply(
    {
      tenantId,
      threadId,
      accountId: job.accountId,
      platform: job.platform,
      recipientId: job.recipientId,
      text: job.text,
      attachmentUrls: job.imageUrls,
      waMediaId: job.waMediaId,
    },
    new Date(),
    { saveReviewPhoto: opts.saveReviewPhoto },
  ).catch((error) => {
    console.error("[chat-runner] review reply failed", error);
    return false;
  });
  if (reviewed) return { handledBy: "review" };
  return { handledBy: "closer", outcome: await runCloserForThread(tenantId, threadId, { debounceMs: opts.debounceMs ?? CLOSER_DEBOUNCE_MS }) };
}

/** Rejects anything that is not a job this version wrote (queue messages are data). */
export function parseInboundJob(value: unknown): InboundJob | null {
  if (!value || typeof value !== "object") return null;
  const j = value as Record<string, unknown>;
  const str = (k: string) => typeof j[k] === "string" && (j[k] as string).length > 0;
  if (j.v !== 1 || !str("tenantId") || !str("threadId") || !str("accountId") || !str("recipientId") || !str("messageId") || !str("at")) return null;
  if (j.platform !== "messenger" && j.platform !== "instagram" && j.platform !== "whatsapp") return null;
  if (typeof j.text !== "string" || !Array.isArray(j.imageUrls) || !j.imageUrls.every((u) => typeof u === "string")) return null;
  if (j.buttonPayload !== null && typeof j.buttonPayload !== "string") return null;
  if (j.waMediaId !== null && typeof j.waMediaId !== "string") return null;
  return j as unknown as InboundJob;
}
