import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { centavosToDecimal, decimalToCentavos, formatPeso, parseAmount } from "./money";

describe("parseAmount (integer centavos)", () => {
  const cases: Array<[string, number, boolean]> = [
    ["1250", 125000, false],
    ["1,250.10", 125010, false],
    ["₱1,250.10", 125010, false],
    ["PHP 1,250.1", 125010, false],
    ["-500.00", 50000, true],
    ["(500.00)", 50000, true],
    ["500.00-", 50000, true],
    ["500.00 DR", 50000, true],
    ["500.00 CR", 50000, false],
    ["0.10", 10, false],
    ["1,250", 125000, false],
    ["1.250,50", 125050, false],
    ["1250,50", 125050, false],
    ["12,345,678.99", 1234567899, false],
  ];
  for (const [raw, centavos, negative] of cases) {
    it(`reads ${raw}`, () => assert.deepEqual(parseAmount(raw), { centavos, negative }));
  }
  it("never guesses", () => {
    for (const raw of ["", "abc", "1.250", "12,50.00", "1.2.3", "10.999"]) {
      assert.equal(parseAmount(raw), null, raw);
    }
  });
  it("follows an explicit style", () => {
    assert.deepEqual(parseAmount("1.250", "comma"), { centavos: 125000, negative: false });
    assert.equal(parseAmount("1.250", "dot"), null);
  });
  it("converts to and from numeric(12,2)", () => {
    assert.equal(centavosToDecimal(125010), "1250.10");
    assert.equal(centavosToDecimal(5), "0.05");
    assert.equal(decimalToCentavos("1250.10"), 125010);
    assert.equal(formatPeso(125010), "₱1,250.10");
  });
});
