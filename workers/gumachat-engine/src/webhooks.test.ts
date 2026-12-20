import { test } from "node:test";
import assert from "node:assert/strict";
import { Hono } from "hono";
import { signMetaBody, verifyMetaSignature } from "./lib/meta-signature";
import { FORWARDED_HEADER, adminWebhookUrl, appSecret, describeBody, handleInbound, handleVerify, verifyToken, type Channel, type WebhookEnv } from "./webhooks";

const ENV: WebhookEnv = { META_APP_SECRET: "app-secret", META_VERIFY_TOKEN: "verify-me", ADMIN_WEBHOOK_ORIGIN: "https://admin.example.test" };
const BODY = JSON.stringify({ object: "page", entry: [{ id: "1", messaging: [{ message: { mid: "m1", text: "hi" } }] }] });

type Call = { url: string; init: RequestInit };

function harness(env: WebhookEnv, reply: (call: Call) => Response | Promise<Response>, beforeForward?: (body: unknown) => Promise<Record<string, number> | void>) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    const call = { url: String(url), init };
    calls.push(call);
    return reply(call);
  }) as unknown as typeof fetch;
  const app = new Hono();
  for (const channel of ["meta", "whatsapp"] as Channel[]) {
    app.get(`/webhooks/${channel}`, (c) => handleVerify(c, env, channel));
    app.post(`/webhooks/${channel}`, (c) => handleInbound(c, env, channel, { fetcher, beforeForward }));
  }
  return { app, calls };
}

async function post(app: Hono, path: string, body: string, headers: Record<string, string>) {
  return app.request(path, { method: "POST", body, headers: { "content-type": "application/json", ...headers } });
}

test("signature matches Meta's rule and rejects tampering", async () => {
  const sig = await signMetaBody(BODY, "app-secret");
  assert.match(sig, /^sha256=[0-9a-f]{64}$/);
  assert.equal(await verifyMetaSignature(BODY, sig, "app-secret"), true);
  assert.equal(await verifyMetaSignature(BODY, sig.toUpperCase().replace("SHA256=", "sha256="), "app-secret"), true);
  assert.equal(await verifyMetaSignature(BODY + " ", sig, "app-secret"), false);
  assert.equal(await verifyMetaSignature(BODY, sig, "other"), false);
  assert.equal(await verifyMetaSignature(BODY, null, "app-secret"), false);
  assert.equal(await verifyMetaSignature(BODY, sig.slice(7), "app-secret"), false);
});

test("a good signature is forwarded unchanged to admin's route, and Meta gets 200", async () => {
  const { app, calls } = harness(ENV, () => new Response(JSON.stringify({ ok: true, saved: 1 }), { status: 200 }));
  const sig = await signMetaBody(BODY, "app-secret");
  const res = await post(app, "/webhooks/meta", BODY, { "x-hub-signature-256": sig });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, forwarded: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://admin.example.test/api/webhooks/meta");
  assert.equal(calls[0].init.body, BODY);
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers["x-hub-signature-256"], sig);
  assert.equal(headers[FORWARDED_HEADER], "1");
});

test("a bad or missing signature is refused and never forwarded", async () => {
  const { app, calls } = harness(ENV, () => new Response("{}"));
  assert.equal((await post(app, "/webhooks/meta", BODY, { "x-hub-signature-256": "sha256=" + "0".repeat(64) })).status, 401);
  assert.equal((await post(app, "/webhooks/meta", BODY, {})).status, 401);
  assert.equal(calls.length, 0);
});

test("admin failing or unreachable answers 502 so Meta retries", async () => {
  const sig = await signMetaBody(BODY, "app-secret");
  for (const reply of [() => new Response("{}", { status: 500 }), () => new Response("{}", { status: 401 }), () => Promise.reject(new TypeError("network"))]) {
    const { app } = harness(ENV, reply);
    const res = await post(app, "/webhooks/meta", BODY, { "x-hub-signature-256": sig });
    assert.equal(res.status, 502);
  }
});

test("WhatsApp uses its own secret, else the main Meta one, and its own admin route", async () => {
  const own = { ...ENV, WHATSAPP_APP_SECRET: "wa-secret" };
  const { app, calls } = harness(own, () => new Response("{}"));
  assert.equal((await post(app, "/webhooks/whatsapp", BODY, { "x-hub-signature-256": await signMetaBody(BODY, "app-secret") })).status, 401);
  assert.equal((await post(app, "/webhooks/whatsapp", BODY, { "x-hub-signature-256": await signMetaBody(BODY, "wa-secret") })).status, 200);
  assert.equal(calls[0].url, "https://admin.example.test/api/webhooks/whatsapp");
  assert.equal(appSecret(ENV, "whatsapp"), "app-secret");
  assert.equal(verifyToken({ META_VERIFY_TOKEN: "a", WHATSAPP_VERIFY_TOKEN: "b" }, "whatsapp"), "b");
});

test("missing secret or admin address answers 503", async () => {
  const sig = await signMetaBody(BODY, "app-secret");
  for (const env of [{ ...ENV, META_APP_SECRET: " " }, { ...ENV, ADMIN_WEBHOOK_ORIGIN: undefined }, { ...ENV, ADMIN_WEBHOOK_ORIGIN: "http://admin.example.test" }]) {
    const { app, calls } = harness(env, () => new Response("{}"));
    assert.equal((await post(app, "/webhooks/meta", BODY, { "x-hub-signature-256": sig })).status, 503);
    assert.equal(calls.length, 0);
  }
});

test("a request the engine forwarded itself is refused, so a wrong address cannot loop", async () => {
  const { app, calls } = harness(ENV, () => new Response("{}"));
  const sig = await signMetaBody(BODY, "app-secret");
  assert.equal((await post(app, "/webhooks/meta", BODY, { "x-hub-signature-256": sig, [FORWARDED_HEADER]: "1" })).status, 508);
  assert.equal(calls.length, 0);
});

test("oversized bodies are refused", async () => {
  const { app, calls } = harness(ENV, () => new Response("{}"));
  const big = "x".repeat(1_000_001);
  assert.equal((await post(app, "/webhooks/meta", big, { "x-hub-signature-256": await signMetaBody(big, "app-secret") })).status, 413);
  assert.equal(calls.length, 0);
});

test("subscription check answers the challenge only for the right token", async () => {
  const { app } = harness(ENV, () => new Response("{}"));
  const ok = await app.request("/webhooks/meta?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345");
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), "12345");
  assert.equal((await app.request("/webhooks/meta?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1")).status, 403);
  assert.equal((await app.request("/webhooks/meta?hub.mode=unsubscribe&hub.verify_token=verify-me")).status, 403);
  const { app: unset } = harness({}, () => new Response("{}"));
  assert.equal((await unset.request("/webhooks/meta?hub.mode=subscribe&hub.verify_token=&hub.challenge=1")).status, 403);
});

test("admin address: https, or http on localhost only", () => {
  assert.equal(adminWebhookUrl({ ADMIN_WEBHOOK_ORIGIN: "https://admin.guma.one/" }, "meta"), "https://admin.guma.one/api/webhooks/meta");
  assert.equal(adminWebhookUrl({ ADMIN_WEBHOOK_ORIGIN: "http://localhost:3001" }, "whatsapp"), "http://localhost:3001/api/webhooks/whatsapp");
  assert.equal(adminWebhookUrl({ ADMIN_WEBHOOK_ORIGIN: "ftp://x" }, "meta"), null);
  assert.equal(adminWebhookUrl({ ADMIN_WEBHOOK_ORIGIN: "not a url" }, "meta"), null);
});

test("log summary counts entries without reading message content", () => {
  assert.deepEqual(describeBody(BODY), { object: "page", entries: 1 });
  assert.deepEqual(describeBody("nope"), { object: null, entries: 0 });
});

test("intake runs before the forward, and a failing intake still forwards", async () => {
  const order: string[] = [];
  const sig = await signMetaBody(BODY, "app-secret");
  const ok = harness(ENV, () => { order.push("forward"); return new Response("{}"); }, async (body) => { order.push("intake:" + (body as { object: string }).object); return { saved: 1 }; });
  assert.equal((await post(ok.app, "/webhooks/meta", BODY, { "x-hub-signature-256": sig })).status, 200);
  assert.deepEqual(order, ["intake:page", "forward"]);
  const failing = harness(ENV, () => new Response("{}"), async () => { throw new Error("db down"); });
  assert.equal((await post(failing.app, "/webhooks/meta", BODY, { "x-hub-signature-256": sig })).status, 200);
  assert.equal(failing.calls.length, 1);
});

test("intake never runs for a bad signature", async () => {
  let ran = false;
  const { app } = harness(ENV, () => new Response("{}"), async () => { ran = true; });
  await post(app, "/webhooks/meta", BODY, { "x-hub-signature-256": "sha256=" + "0".repeat(64) });
  assert.equal(ran, false);
});
