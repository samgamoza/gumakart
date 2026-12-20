import { test } from "node:test";
import assert from "node:assert/strict";
import type { InboundJob } from "@gumakart/chat-runner";
import { consumeBatch, consumeOne, retryDelaySeconds } from "./consumer";
import type { MessageBatch, QueueMessage } from "./workers-types";

const JOB: InboundJob = { v: 1, tenantId: "t", threadId: "th", accountId: "a", platform: "messenger", recipientId: "b", messageId: "m", text: "hi", imageUrls: [], buttonPayload: null, waMediaId: null, at: new Date().toISOString() };

function message(body: unknown, attempts = 1) {
  const state = { acked: false, retried: null as null | { delaySeconds?: number } };
  const m: QueueMessage<unknown> = { id: "q1", timestamp: new Date(), body, attempts, ack: () => { state.acked = true; }, retry: (o) => { state.retried = o ?? {}; } };
  return { m, state };
}

test("a job is answered and acknowledged", async () => {
  const { m, state } = message(JOB);
  let seen: InboundJob | null = null;
  await consumeOne(m, async (j) => { seen = j; return { handledBy: "closer", outcome: { status: "sent", servedBy: "bridge" } }; });
  assert.equal(seen!.threadId, "th");
  assert.equal(state.acked, true);
  assert.equal(state.retried, null);
});

test("a throw retries with a growing delay", async () => {
  const { m, state } = message(JOB, 2);
  await consumeOne(m, async () => { throw new Error("ai down"); });
  assert.equal(state.acked, false);
  assert.deepEqual(state.retried, { delaySeconds: 30 });
  assert.deepEqual([1, 2, 3, 4, 9].map(retryDelaySeconds), [10, 30, 90, 270, 300]);
});

test("an unreadable job is dropped, never retried or answered", async () => {
  for (const body of [null, "x", { ...JOB, v: 2 }, { ...JOB, platform: "sms" }, { ...JOB, tenantId: "" }, { ...JOB, imageUrls: [1] }]) {
    const { m, state } = message(body);
    let ran = false;
    await consumeOne(m, async () => { ran = true; return { handledBy: "closer" }; });
    assert.equal(ran, false);
    assert.equal(state.acked, true);
  }
});

test("a batch runs every message even when one fails", async () => {
  const a = message(JOB);
  const b = message({ ...JOB, threadId: "boom" });
  const c = message({ ...JOB, threadId: "th3" });
  const batch: MessageBatch<unknown> = { queue: "q", messages: [a.m, b.m, c.m], ackAll() {}, retryAll() {} };
  await consumeBatch(batch, async (j) => { if (j.threadId === "boom") throw new Error("x"); return { handledBy: "closer" }; });
  assert.equal(a.state.acked, true);
  assert.notEqual(b.state.retried, null);
  assert.equal(c.state.acked, true);
});
