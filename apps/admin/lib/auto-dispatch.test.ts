import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AUTO_COURIERS, autoPolicy } from "./auto-dispatch-policy";

describe("auto-dispatch policy", () => {
  it("tries BayanGo first, then the other courier apps, never own rider", () => {
    const p = autoPolicy({ allow: ["manual"], manualFlatFee: 60, preferInHouse: false });
    assert.deepEqual(p.allow, ["bayango", "lalamove", "grab"], "the checkout-fee choice (manual here) doesn't limit it");
    assert.equal(p.preferInHouse, true, "BayanGo goes first");
    assert.ok(!p.allow!.includes("manual"));
    assert.equal(p.manualFlatFee, 60, "the rest of the shop policy is kept");
  });

  it("the failover after a BayanGo booking with no rider leaves BayanGo out", () => {
    assert.deepEqual(autoPolicy({}, ["bayango"]).allow, ["lalamove", "grab"]);
    assert.deepEqual(AUTO_COURIERS[0], "bayango");
  });
});
