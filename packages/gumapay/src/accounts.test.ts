import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { receivingAccountsFrom } from "./accounts";

describe("receivingAccountsFrom", () => {
  it("lists only filled-in accounts with last 4 digits", () => {
    const accounts = receivingAccountsFrom({ gcashNumber: "0917 123 4417", gcashName: "Maria D.", mayaNumber: "", bankAccountNumber: "001234567890", bankName: "BPI" });
    assert.deepEqual(accounts.map((a) => [a.key, a.label]), [
      ["gcash", "GCash •••• 4417 (Maria D.)"],
      ["bank", "BPI •••• 7890"],
    ]);
  });
  it("is empty without settings", () => assert.deepEqual(receivingAccountsFrom(null), []));
});
