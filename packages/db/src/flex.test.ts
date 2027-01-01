import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { flexFileKey, isFlexHash, isFlexId, isFlexKind, isFlexTime } from "./queries/flex";

describe("GumaFlex project store: what a request may name", () => {
  it("accepts only workspaces and projects", () => {
    assert.equal(isFlexKind("workspace"), true);
    assert.equal(isFlexKind("project"), true);
    assert.equal(isFlexKind("user"), false);
  });

  it("accepts ids the app makes, and nothing that could reach another path", () => {
    assert.equal(isFlexId("3f2b8c1e-5a77-4c0e-9d1a-2b6f0c9e8d11"), true);
    assert.equal(isFlexId("k3j2h4g5l6m7n8"), true);
    assert.equal(isFlexId("../etc"), false);
    assert.equal(isFlexId("short"), false);
    assert.equal(isFlexId("a".repeat(65)), false);
  });

  it("accepts a SHA-256 in lower-case hex only", () => {
    assert.equal(isFlexHash("a".repeat(64)), true);
    assert.equal(isFlexHash("A".repeat(64)), false);
    assert.equal(isFlexHash("a".repeat(63)), false);
    assert.equal(isFlexHash(`${"a".repeat(60)}/../`), false);
  });

  it("refuses a clock far in the future, which would win every later save", () => {
    const now = 1_800_000_000_000;
    assert.equal(isFlexTime(now, now), true);
    assert.equal(isFlexTime(now + 3600 * 1000, now), true);
    assert.equal(isFlexTime(now + 48 * 3600 * 1000, now), false);
    assert.equal(isFlexTime(0, now), false);
    assert.equal(isFlexTime("1800000000000", now), false);
    assert.equal(isFlexTime(1.5, now), false);
  });

  it("keeps each user's files under their own folder", () => {
    assert.equal(flexFileKey("user-1", "a".repeat(64)), `flex/user-1/${"a".repeat(64)}`);
  });
});
