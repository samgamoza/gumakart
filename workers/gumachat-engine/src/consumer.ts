import { answerInboundMessage, parseInboundJob, type AnswerOptions, type InboundAnswer, type InboundJob } from "@gumakart/chat-runner";
import type { MessageBatch, QueueMessage } from "./workers-types";

/**
 * Slice 3: the queue consumer. Each message is one buyer message from a shop on the engine;
 * it runs the same steps admin runs after its webhook response (src/intake.ts explains the split).
 *
 * Messages in one batch run side by side: different chats do not wait for each other, and two
 * messages in the same chat are kept apart by the closer's lock (`closer:<threadId>`).
 * A throw retries the message with a growing delay; after max_retries it goes to the dead-letter
 * queue, and admin's unanswered-chat sweep still answers the chat.
 */
export type Answer = (job: InboundJob, opts?: AnswerOptions) => Promise<InboundAnswer>;

/** 10 s, 30 s, 90 s… capped at 5 minutes. */
export function retryDelaySeconds(attempts: number): number {
  return Math.min(300, 10 * 3 ** Math.max(0, attempts - 1));
}

export async function consumeOne(message: QueueMessage<unknown>, answer: Answer = answerInboundMessage, now: () => number = Date.now): Promise<void> {
  const job = parseInboundJob(message.body);
  if (!job) {
    console.error(JSON.stringify({ at: "gumachat-engine.answer", ok: false, reason: "bad_job", id: message.id }));
    message.ack(); // never retry something that can't be read
    return;
  }
  const started = now();
  try {
    const result = await answer(job);
    message.ack();
    console.log(
      JSON.stringify({
        at: "gumachat-engine.answer",
        ok: true,
        tenantId: job.tenantId,
        platform: job.platform,
        handledBy: result.handledBy,
        status: result.outcome?.status ?? null,
        reason: result.outcome?.reason ?? null,
        servedBy: result.outcome?.servedBy ?? null,
        attempts: message.attempts,
        runMs: now() - started,
        // From the buyer's message to the end of this run: the number to compare with admin.
        sinceBuyerMs: now() - Date.parse(job.at),
      }),
    );
  } catch (error) {
    const delaySeconds = retryDelaySeconds(message.attempts);
    console.error(
      JSON.stringify({
        at: "gumachat-engine.answer",
        ok: false,
        tenantId: job.tenantId,
        platform: job.platform,
        attempts: message.attempts,
        retryInSeconds: delaySeconds,
        error: error instanceof Error ? error.message.slice(0, 300) : "error",
      }),
    );
    message.retry({ delaySeconds });
  }
}

export async function consumeBatch(batch: MessageBatch<unknown>, answer?: Answer): Promise<void> {
  await Promise.allSettled(batch.messages.map((m) => consumeOne(m, answer)));
}
