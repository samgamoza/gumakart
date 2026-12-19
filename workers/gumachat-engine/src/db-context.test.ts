import { test } from "node:test";
import assert from "node:assert/strict";
import { currentRequestContext, withRequestContext } from "./db-context";

test("each run sees its own context, and none outside a run", async () => {
  assert.equal(currentRequestContext(), undefined);
  const seen = await Promise.all(
    ["a", "b"].map((id) =>
      withRequestContext({ HYPERDRIVE: { connectionString: `postgres://${id}` } }, undefined, async () => {
        await new Promise((r) => setTimeout(r, id === "a" ? 20 : 5));
        return currentRequestContext()?.env.HYPERDRIVE?.connectionString;
      }),
    ),
  );
  assert.deepEqual(seen, ["postgres://a", "postgres://b"]);
  assert.equal(currentRequestContext(), undefined);
});

test("two runs never share a context object", () => {
  const first = withRequestContext({}, undefined, () => currentRequestContext());
  const second = withRequestContext({}, undefined, () => currentRequestContext());
  assert.ok(first && second);
  assert.notEqual(first, second);
});
