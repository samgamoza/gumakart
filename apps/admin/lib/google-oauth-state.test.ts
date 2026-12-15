import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createGoogleOAuthState, parseGoogleOAuthState, safeNextPath } from "./google-oauth-state";

describe("Google sign-in return path", () => {
  it("keeps same-site paths, query included", () => {
    assert.equal(safeNextPath("/oauth/authorize?client_id=gumaads&state=x"), "/oauth/authorize?client_id=gumaads&state=x");
    assert.equal(safeNextPath("/orders"), "/orders");
  });

  it("never becomes an open redirect", () => {
    for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "evil", "", null, undefined, `/${"x".repeat(2048)}`]) {
      assert.equal(safeNextPath(bad), null, String(bad));
    }
  });

  it("round-trips next through the state and drops a tampered one", () => {
    const { state } = createGoogleOAuthState("login", "/oauth/authorize?x=1");
    assert.equal(parseGoogleOAuthState(state)?.next, "/oauth/authorize?x=1");
    const tampered = Buffer.from(JSON.stringify({ intent: "login", nonce: "n", next: "//evil.example" })).toString("base64url");
    assert.equal(parseGoogleOAuthState(tampered)?.next, null);
    assert.equal(parseGoogleOAuthState(createGoogleOAuthState("signup").state)?.next, null);
  });
});
