/** Studio auto-posting: Graph API call order for each post type, against a fake Graph API. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { captionWithLink, publishMetaPost } from "./meta-publish";

type Call = { method: string; path: string; body: Record<string, unknown> | null };
let calls: Call[] = [];
let respond: (c: Call) => { status?: number; json: unknown } = () => ({ json: {} });
const realFetch = globalThis.fetch;

beforeEach(() => {
  calls = [];
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    const c: Call = {
      method: init?.method ?? "GET",
      path: u.pathname.replace(/^\/v\d+\.\d+/, ""),
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
    };
    calls.push(c);
    const r = respond(c);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const fb = { platform: "facebook" as const, pageId: "PAGE", token: "tok" };
const ig = { platform: "instagram" as const, igUserId: "IG", token: "tok" };

describe("captionWithLink", () => {
  it("appends the link for media posts and Instagram, not for Facebook text posts", () => {
    assert.equal(captionWithLink("Hi", "https://s/c/1", "photo", "facebook"), "Hi\n\nhttps://s/c/1");
    assert.equal(captionWithLink("Hi", "https://s/c/1", "text", "facebook"), "Hi");
    assert.equal(captionWithLink("Hi https://s/c/1", "https://s/c/1", "photo", "instagram"), "Hi https://s/c/1");
  });
});

describe("publishMetaPost", () => {
  it("returns a labeled mock when there's no token outside production", async () => {
    const r = await publishMetaPost({ ...fb, token: null }, { kind: "text", caption: "x", mediaUrls: [], linkUrl: null });
    assert.equal(r.ok && r.mock, true);
    assert.equal(calls.length, 0);
  });

  it("Facebook photo: one /photos call, then the permalink", async () => {
    respond = (c) => (c.path === "/PAGE/photos" ? { json: { id: "ph1", post_id: "PAGE_99" } } : { json: { permalink_url: "https://fb/p/99" } });
    const r = await publishMetaPost(fb, { kind: "photo", caption: "Tote", mediaUrls: ["https://img/a.jpg"], linkUrl: null });
    assert.deepEqual(r, { ok: true, postId: "PAGE_99", permalink: "https://fb/p/99" });
    assert.equal(calls[0]!.body!.url, "https://img/a.jpg");
  });

  it("Facebook carousel: unpublished photos, then one feed post attaching them", async () => {
    let n = 0;
    respond = (c) => {
      if (c.path === "/PAGE/photos") return { json: { id: `m${++n}` } };
      if (c.path === "/PAGE/feed") return { json: { id: "PAGE_1" } };
      return { json: {} };
    };
    const r = await publishMetaPost(fb, { kind: "carousel", caption: "Set", mediaUrls: ["https://a", "https://b"], linkUrl: null });
    assert.equal(r.ok, true);
    assert.deepEqual(calls[0]!.body, { url: "https://a", published: false });
    assert.deepEqual(calls[2]!.body!.attached_media, [{ media_fbid: "m1" }, { media_fbid: "m2" }]);
  });

  it("Instagram reel: container, wait until FINISHED, publish", async () => {
    let polls = 0;
    respond = (c) => {
      if (c.method === "POST" && c.path === "/IG/media") return { json: { id: "cont1" } };
      if (c.method === "GET" && c.path === "/cont1") return { json: { status_code: ++polls < 2 ? "IN_PROGRESS" : "FINISHED" } };
      if (c.path === "/IG/media_publish") return { json: { id: "media9" } };
      if (c.path === "/media9") return { json: { permalink: "https://ig/p/9" } };
      return { json: {} };
    };
    const r = await publishMetaPost(ig, { kind: "reel", caption: "Reel", mediaUrls: ["https://v/1.mp4"], linkUrl: null }, { videoWaitMs: 10_000 });
    assert.deepEqual(r, { ok: true, postId: "media9", permalink: "https://ig/p/9" });
    assert.equal(calls[0]!.body!.media_type, "REELS");
    assert.deepEqual(calls.find((c) => c.path === "/IG/media_publish")!.body, { creation_id: "cont1" });
  });

  it("Instagram video still processing → retryable, and nothing published", async () => {
    respond = (c) => (c.path === "/IG/media" ? { json: { id: "c" } } : { json: { status_code: "IN_PROGRESS" } });
    const r = await publishMetaPost(ig, { kind: "video", caption: "v", mediaUrls: ["https://v"], linkUrl: null }, { videoWaitMs: 0 });
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.retry, true);
    assert.equal(calls.some((c) => c.path === "/IG/media_publish"), false);
  });

  it("an expired token is permanent; a rate limit is retryable", async () => {
    respond = () => ({ status: 400, json: { error: { message: "Session has expired", code: 190 } } });
    const a = await publishMetaPost(fb, { kind: "text", caption: "x", mediaUrls: [], linkUrl: null });
    assert.deepEqual(a.ok ? null : [a.code, a.retry], [190, false]);
    respond = () => ({ status: 400, json: { error: { message: "Too many calls", code: 4 } } });
    const b = await publishMetaPost(fb, { kind: "text", caption: "x", mediaUrls: [], linkUrl: null });
    assert.deepEqual(b.ok ? null : [b.code, b.retry], [4, true]);
  });
});
