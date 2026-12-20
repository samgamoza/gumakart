import { test } from "node:test";
import assert from "node:assert/strict";
import type { InboundJob, InboundMessage } from "@gumakart/chat-runner";
import { intake, parseInbound, type IntakeDeps } from "./intake";

function msg(accountExternalId: string, messageId: string): InboundMessage {
  return { platform: "messenger", accountExternalId, userId: "buyer", messageId, text: "hi", kind: "text", at: new Date("2026-12-19T00:00:00Z"), echo: false, buyerName: null, attachments: [], buttonPayload: null, waMediaId: null };
}

function job(messageId: string, tenantId: string): InboundJob {
  return { v: 1, tenantId, threadId: "th-" + messageId, accountId: "acc", platform: "messenger", recipientId: "buyer", messageId, text: "hi", imageUrls: [], buttonPayload: null, waMediaId: null, at: "2026-12-19T00:00:00.000Z" };
}

const ACCOUNTS: Record<string, { id: string; tenantId: string }> = { "page-engine": { id: "a1", tenantId: "t-engine" }, "page-admin": { id: "a2", tenantId: "t-admin" } };

function deps(over: Partial<IntakeDeps> & { messages: InboundMessage[] }) {
  const queued: InboundJob[] = [];
  const ranNow: InboundJob[] = [];
  const saved: string[] = [];
  const d: IntakeDeps = {
    parse: () => over.messages,
    findAccount: (async (m: InboundMessage) => ACCOUNTS[m.accountExternalId] ?? null) as unknown as IntakeDeps["findAccount"],
    engines: async (ids: string[]) => new Map(ids.map((id) => [id, id === "t-engine" ? ("engine" as const) : ("admin" as const)])),
    save: (async (account: { tenantId: string }, m: InboundMessage) => {
      saved.push(m.messageId);
      return job(m.messageId, account.tenantId);
    }) as unknown as IntakeDeps["save"],
    enqueue: async (j) => {
      queued.push(j);
    },
    runNow: (j) => {
      ranNow.push(j);
    },
    ...over,
  };
  return { d, queued, ranNow, saved };
}

test("only shops on the engine are saved and queued; admin shops and unknown accounts are left alone", async () => {
  const { d, queued, saved } = deps({ messages: [msg("page-engine", "m1"), msg("page-admin", "m2"), msg("page-unknown", "m3")] });
  const r = await intake("meta", {}, d);
  assert.deepEqual(saved, ["m1"]);
  assert.deepEqual(queued.map((j) => j.messageId), ["m1"]);
  assert.deepEqual(r, { messages: 3, saved: 1, queued: 1, ranNow: 0, leftToAdmin: 0 });
});

test("a repeat or the Page's own message is saved-as-nothing and not queued", async () => {
  const { d, queued } = deps({ messages: [msg("page-engine", "m1")], save: (async () => null) as unknown as IntakeDeps["save"] });
  const r = await intake("meta", {}, d);
  assert.equal(queued.length, 0);
  assert.equal(r.saved, 1);
});

test("a failed save leaves the message to admin", async () => {
  const { d, queued } = deps({ messages: [msg("page-engine", "m1")], save: (async () => { throw new Error("db"); }) as unknown as IntakeDeps["save"] });
  const r = await intake("meta", {}, d);
  assert.equal(queued.length, 0);
  assert.equal(r.leftToAdmin, 1);
});

test("a refused queue send answers in this request instead", async () => {
  const { d, ranNow } = deps({ messages: [msg("page-engine", "m1")], enqueue: async () => { throw new Error("queue full"); } });
  const r = await intake("meta", {}, d);
  assert.deepEqual(ranNow.map((j) => j.messageId), ["m1"]);
  assert.equal(r.ranNow, 1);
});

test("a failed account lookup leaves that message to admin and keeps going", async () => {
  const { d, saved } = deps({
    messages: [msg("boom", "m0"), msg("page-engine", "m1")],
    findAccount: (async (m: InboundMessage) => { if (m.accountExternalId === "boom") throw new Error("db"); return ACCOUNTS[m.accountExternalId]; }) as unknown as IntakeDeps["findAccount"],
  });
  await intake("meta", {}, d);
  assert.deepEqual(saved, ["m1"]);
});

test("real Meta and WhatsApp bodies are read into one shape", () => {
  const meta = parseInbound("meta", { object: "page", entry: [{ id: "PAGE", messaging: [{ sender: { id: "PSID" }, recipient: { id: "PAGE" }, timestamp: 1, message: { mid: "mid.1", text: "magkano po" } }] }] });
  assert.equal(meta.length, 1);
  assert.equal(meta[0].platform, "messenger");
  assert.equal(meta[0].accountExternalId, "PAGE");
  assert.equal(meta[0].userId, "PSID");
  assert.equal(meta[0].text, "magkano po");
  const wa = parseInbound("whatsapp", {
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "PNID" }, contacts: [{ wa_id: "63917", profile: { name: "Ana" } }], messages: [{ from: "63917", id: "wamid.1", timestamp: "1", type: "text", text: { body: "hello" } }] } }] }],
  });
  assert.equal(wa.length, 1);
  assert.equal(wa[0].platform, "whatsapp");
  assert.equal(wa[0].accountExternalId, "PNID");
  assert.equal(wa[0].buyerName, "Ana");
});
