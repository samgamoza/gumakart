import { test } from "node:test";
import assert from "node:assert/strict";
import { app } from "./app";

test("health reports the service, its mode and slice", async () => {
  const res = await app.request("/", {}, { GUMACHAT_ENGINE: "0" });
  assert.equal(res.status, 200);
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(body.service, "gumachat-engine");
  assert.equal(body.mode, "off");
  assert.equal(body.slice, 3);
});

test("other routes answer 503 while the engine is off", async () => {
  for (const path of ["/webhooks/meta", "/api/anything"]) {
    const res = await app.request(path, { method: "POST" }, {});
    assert.equal(res.status, 503, path);
  }
});

test("unknown routes answer 404 when on", async () => {
  const res = await app.request("/api/anything", {}, { GUMACHAT_ENGINE: "1" });
  assert.equal(res.status, 404);
});

test("webhooks are wired in when on, and answer 503 until secrets and admin's address are set", async () => {
  for (const path of ["/webhooks/meta", "/webhooks/whatsapp"]) {
    const res = await app.request(path, { method: "POST", body: "{}" }, { GUMACHAT_ENGINE: "1" });
    assert.equal(res.status, 503, path);
    assert.equal(((await res.json()) as { error: string }).error, "Not configured");
    const verify = await app.request(path + "?hub.mode=subscribe&hub.verify_token=x", {}, { GUMACHAT_ENGINE: "1" });
    assert.equal(verify.status, 403, path);
  }
});

test("db health is hidden without an admin key and refuses a wrong one", async () => {
  assert.equal((await app.request("/health/db", {}, {})).status, 404);
  const wrong = await app.request("/health/db", { headers: { authorization: "Bearer nope" } }, { ENGINE_ADMIN_KEY: "secret" });
  assert.equal(wrong.status, 401);
  const none = await app.request("/health/db", {}, { ENGINE_ADMIN_KEY: "secret" });
  assert.equal(none.status, 401);
});
