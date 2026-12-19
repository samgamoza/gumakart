import { test } from "node:test";
import assert from "node:assert/strict";
import { engineMode, isEngineOn } from "./mode";

test("only the exact string 1 turns the engine on", () => {
  assert.equal(engineMode({ GUMACHAT_ENGINE: "1" }), "on");
  for (const v of [undefined, null, "", "0", "true", "TRUE", " 1", "1 ", "yes", "on"]) {
    assert.equal(isEngineOn({ GUMACHAT_ENGINE: v }), false, `value ${JSON.stringify(v)} must stay off`);
  }
  assert.equal(isEngineOn({}), false);
});
