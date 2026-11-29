import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SeventeenTrackError, getTrackInfo, registerTrackingNumbers, retrackNumbers, stopTracking } from "./seventeen-track";

function fakeFetch(handler: (url: string, init: RequestInit) => { status?: number; body: unknown }) {
  const calls: Array<{ url: string; body: unknown; headers: Record<string, string> }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> });
    const r = handler(url, init);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe("17TRACK client", () => {
  it("register sends the key header, carrier and no auto-detection when the carrier is known", async () => {
    const { impl, calls } = fakeFetch(() => ({ body: { code: 0, data: { accepted: [{ origin: 2, number: "JT1234567", carrier: 100240 }], rejected: [] } } }));
    const out = await registerTrackingNumbers([{ number: "JT1234567", carrier: 100240 }], { key: "k", fetchImpl: impl });
    assert.equal(calls[0]!.url, "https://api.17track.net/track/v2.4/register");
    assert.equal(calls[0]!.headers["17token"], "k");
    assert.deepEqual(calls[0]!.body, [{ number: "JT1234567", carrier: 100240, auto_detection: false }]);
    assert.deepEqual(out, [{ number: "JT1234567", result: "registered", carrier: 100240, error: null }]);
  });

  it("already registered is a success (retry never duplicates); bad format fails; quota retries", async () => {
    const { impl } = fakeFetch(() => ({
      body: {
        code: 0,
        data: {
          accepted: [],
          rejected: [
            { number: "A1234567", carrier: 100240, error: { code: -18019901, message: "already registered" } },
            { number: "B1", carrier: 0, error: { code: -18010012, message: "format invalid" } },
            { number: "C1234567", carrier: 0, error: { code: -18019908, message: "quota" } },
          ],
        },
      },
    }));
    const out = await registerTrackingNumbers([{ number: "A1234567" }, { number: "B1" }, { number: "C1234567" }], { key: "k", fetchImpl: impl });
    assert.deepEqual(out.map((o) => o.result), ["registered", "failed", "retry"]);
    assert.equal(out[0]!.alreadyRegistered, true);
    assert.match(out[1]!.error!, /format/);
  });

  it("batches at 40 numbers", async () => {
    const { impl, calls } = fakeFetch(() => ({ body: { code: 0, data: { accepted: [], rejected: [] } } }));
    await registerTrackingNumbers(Array.from({ length: 85 }, (_, i) => ({ number: `N${1000000 + i}` })), { key: "k", fetchImpl: impl });
    assert.deepEqual(calls.map((c) => (c.body as unknown[]).length), [40, 40, 5]);
  });

  it("HTTP 429/5xx and network errors are retryable; 401 is not", async () => {
    for (const [status, retryable] of [[429, true], [503, true], [401, false]] as const) {
      const { impl } = fakeFetch(() => ({ status, body: {} }));
      await assert.rejects(registerTrackingNumbers([{ number: "X1234567" }], { key: "k", fetchImpl: impl }), (e: unknown) => e instanceof SeventeenTrackError && e.retryable === retryable);
    }
    const broken = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    await assert.rejects(registerTrackingNumbers([{ number: "X1234567" }], { key: "k", fetchImpl: broken }), (e: unknown) => e instanceof SeventeenTrackError && e.retryable);
  });

  it("gettrackinfo returns track_info; stoptrack treats 'not tracked' as done", async () => {
    const { impl } = fakeFetch((url) =>
      url.endsWith("gettrackinfo")
        ? { body: { code: 0, data: { accepted: [{ number: "JT1234567", carrier: 100240, track_info: { tracking: { providers: [] } } }], rejected: [] } } }
        : { body: { code: 0, data: { accepted: [{ number: "A1234567" }], rejected: [{ number: "B1234567", error: { code: -18019906, message: "not tracked" } }] } } }
    );
    const info = await getTrackInfo([{ number: "JT1234567", carrier: 100240 }], { key: "k", fetchImpl: impl });
    assert.equal(info[0]!.carrier, 100240);
    assert.deepEqual(await stopTracking([{ number: "A1234567" }, { number: "B1234567" }], { key: "k", fetchImpl: impl }), ["A1234567", "B1234567"]);
  });

  it("a provider that never answers fails fast and is retryable", async () => {
    const hang = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      })) as unknown as typeof fetch;
    const started = Date.now();
    await assert.rejects(
      registerTrackingNumbers([{ number: "X1234567" }], { key: "k", fetchImpl: hang, timeoutMs: 50 }),
      (e: unknown) => e instanceof SeventeenTrackError && e.retryable && /didn't answer/.test(e.message)
    );
    assert.ok(Date.now() - started < 2000);
  });

  it("retrack posts to /retrack and returns restarted numbers", async () => {
    const { impl, calls } = fakeFetch(() => ({ body: { code: 0, data: { accepted: [{ number: "A1234567" }], rejected: [{ number: "B1234567", error: { code: -18019904 } }] } } }));
    assert.deepEqual(await retrackNumbers([{ number: "A1234567", carrier: 100240 }, { number: "B1234567" }], { key: "k", fetchImpl: impl }), ["A1234567"]);
    assert.equal(calls[0]!.url, "https://api.17track.net/track/v2.4/retrack");
  });
});
