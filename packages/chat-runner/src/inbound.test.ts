import { test } from "node:test";
import assert from "node:assert/strict";
import { fromMetaEvent, fromWhatsAppEvent, parseInboundJob, type InboundJob } from "./inbound";

test("Meta and WhatsApp events become one shape", () => {
  const at = new Date();
  const m = fromMetaEvent({ platform: "instagram", accountExternalId: "IG", userId: "U", echo: false, messageId: "mid", text: "hi", kind: "image", attachments: [{ type: "image", url: "https://cdn/x.jpg" }], at, postbackPayload: "CLOSER:SWITCH_COD:abc" });
  assert.equal(m.platform, "instagram");
  assert.equal(m.buttonPayload, "CLOSER:SWITCH_COD:abc");
  assert.equal(m.waMediaId, null);
  const w = fromWhatsAppEvent({ phoneNumberId: "PN", waId: "639", name: "Ana", messageId: "wamid", text: "", kind: "image", mediaId: "MEDIA", at });
  assert.deepEqual([w.platform, w.accountExternalId, w.userId, w.buyerName, w.waMediaId, w.buttonPayload, w.echo], ["whatsapp", "PN", "639", "Ana", "MEDIA", null, false]);
});

test("queue jobs are checked before use", () => {
  const job: InboundJob = { v: 1, tenantId: "t", threadId: "th", accountId: "a", platform: "whatsapp", recipientId: "r", messageId: "m", text: "", imageUrls: [], buttonPayload: null, waMediaId: "x", at: "2026-12-19T00:00:00.000Z" };
  assert.deepEqual(parseInboundJob(JSON.parse(JSON.stringify(job))), job);
  assert.equal(parseInboundJob({ ...job, v: 2 }), null);
  assert.equal(parseInboundJob({ ...job, threadId: 5 }), null);
  assert.equal(parseInboundJob({ ...job, buttonPayload: 1 }), null);
  assert.equal(parseInboundJob([]), null);
});
