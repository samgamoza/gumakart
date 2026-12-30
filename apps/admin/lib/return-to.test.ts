import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { captureReturnTo, isAppSignIn } from "./return-to";

const AUTHORIZE = "/oauth/authorize?response_type=code&client_id=gumaads&redirect_uri=https%3A%2F%2Fgumaads.vercel.app%2Fauth%2Fcallback&state=x";
const box = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe("Going back to the app a new seller came from", () => {
  it("keeps the whole sign-in address from the login page until the shop is made", () => {
    const tab = box();
    assert.equal(captureReturnTo(`?next=${encodeURIComponent(AUTHORIZE)}`, tab), AUTHORIZE);
    assert.equal(captureReturnTo("", tab), AUTHORIZE); // /signup, and /signup/shop after Google
  });

  it("is nothing for a seller who came for Guma Kart", () => {
    assert.equal(captureReturnTo("", box()), null);
    assert.equal(captureReturnTo("?next=%2Forders", box()), null);
  });

  it("never points at another site or page", () => {
    for (const bad of ["https://evil.example/oauth/authorize?x", "//evil.example/oauth/authorize?x", "/\\evil.example", "/oauth/authorize", "/oauth/authorize?response_type=code", `/oauth/authorize?${"x".repeat(2048)}`, "", null]) {
      assert.equal(isAppSignIn(bad), false, String(bad));
    }
    const tab = box();
    tab.setItem("gk-return-to", JSON.stringify({ to: "https://evil.example", at: Date.now() }));
    assert.equal(captureReturnTo("", tab), null);
  });

  it("is forgotten after an hour, and damaged values are ignored", () => {
    const tab = box();
    tab.setItem("gk-return-to", JSON.stringify({ to: AUTHORIZE, at: Date.now() - 3_600_001 }));
    assert.equal(captureReturnTo("", tab), null);
    tab.setItem("gk-return-to", "{oops");
    assert.equal(captureReturnTo("", tab), null);
  });
});
