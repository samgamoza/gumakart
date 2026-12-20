import {
  findInboundAccount,
  fromMetaEvent,
  fromWhatsAppEvent,
  saveInboundMessage,
  type InboundJob,
  type InboundMessage,
} from "@gumakart/chat-runner";
import { getChatEngines } from "@gumakart/db";
import { parseMetaWebhook, parseWhatsAppWebhook } from "@gumakart/services";
import type { Channel } from "./webhooks";

/**
 * Slice 3 intake. Runs after the signature check and before the body is forwarded to admin.
 *
 * For shops switched to the engine (chat_engine_settings.engine = 'engine'), the engine saves the
 * message first and queues it for the closer. Admin then gets the same body and finds those
 * messages already saved, so it skips them: that is how one webhook is split between the two
 * without changing admin. Shops still on admin are not touched here, and admin answers them.
 *
 * Anything that goes wrong for an engine shop falls back to admin or to its safety net:
 *  - the save fails: nothing is saved, so admin saves and answers it as today;
 *  - the queue refuses the job: the closer runs in this request instead (waitUntil);
 *  - a queued job keeps failing: admin's unanswered-chat sweep still covers engine shops in slice 3.
 */
export interface IntakeDeps {
  enqueue: (job: InboundJob) => Promise<void>;
  /** Runs a job in this request when the queue refuses it. */
  runNow: (job: InboundJob) => void;
  parse?: (channel: Channel, body: unknown) => InboundMessage[];
  findAccount?: typeof findInboundAccount;
  engines?: typeof getChatEngines;
  save?: typeof saveInboundMessage;
}

export interface IntakeResult {
  messages: number;
  /** Messages for engine shops that the engine saved. */
  saved: number;
  queued: number;
  ranNow: number;
  /** Engine-shop messages left to admin because the save failed. */
  leftToAdmin: number;
}

export function parseInbound(channel: Channel, body: unknown): InboundMessage[] {
  return channel === "whatsapp" ? parseWhatsAppWebhook(body).map(fromWhatsAppEvent) : parseMetaWebhook(body).map(fromMetaEvent);
}

export async function intake(channel: Channel, body: unknown, deps: IntakeDeps): Promise<IntakeResult> {
  const parse = deps.parse ?? parseInbound;
  const findAccount = deps.findAccount ?? findInboundAccount;
  const engines = deps.engines ?? getChatEngines;
  const save = deps.save ?? saveInboundMessage;
  const out: IntakeResult = { messages: 0, saved: 0, queued: 0, ranNow: 0, leftToAdmin: 0 };

  const messages = parse(channel, body);
  out.messages = messages.length;
  if (!messages.length) return out;

  const accounts = await Promise.all(
    messages.map((m) =>
      findAccount(m).catch((error) => {
        console.error("[gumachat-engine] account lookup failed; leaving it to admin", error instanceof Error ? error.message : error);
        return null;
      }),
    ),
  );
  const tenantIds = accounts.flatMap((a) => (a ? [a.tenantId] : []));
  const engineOf = await engines(tenantIds);

  // In order, so a buyer's messages are saved in the order Meta sent them.
  for (let i = 0; i < messages.length; i++) {
    const account = accounts[i];
    if (!account || engineOf.get(account.tenantId) !== "engine") continue;
    let job: InboundJob | null;
    try {
      job = await save(account, messages[i]);
    } catch (error) {
      out.leftToAdmin += 1;
      console.error("[gumachat-engine] save failed; admin will save and answer it", error instanceof Error ? error.message : error);
      continue;
    }
    out.saved += 1;
    if (!job) continue; // a repeat or the Page's own message: nothing to answer
    try {
      await deps.enqueue(job);
      out.queued += 1;
    } catch (error) {
      console.error("[gumachat-engine] queue refused a job; answering in this request", error instanceof Error ? error.message : error);
      deps.runNow(job);
      out.ranNow += 1;
    }
  }
  return out;
}
