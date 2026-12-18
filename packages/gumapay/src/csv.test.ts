import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectSeparator, parseCsv } from "./csv";

describe("parseCsv", () => {
  it("reads quoted fields, escaped quotes, CRLF and a BOM", () => {
    const text = '\uFEFFDate,Description,Amount\r\n2026-12-18,"Payment, SUN-0043 ""Ana""",1250.00\r\n\r\n';
    assert.deepEqual(parseCsv(text), [
      ["Date", "Description", "Amount"],
      ["2026-12-18", 'Payment, SUN-0043 "Ana"', "1250.00"],
    ]);
  });
  it("keeps a newline inside quotes", () => {
    assert.deepEqual(parseCsv('a,b\n"x\ny",z'), [["a", "b"], ["x\ny", "z"]]);
  });
  it("detects ; and tab separators", () => {
    assert.equal(detectSeparator("Date;Amount;Ref\n1;2;3"), ";");
    assert.equal(detectSeparator("Date\tAmount\tRef"), "\t");
    assert.equal(detectSeparator('"a;b",c,d'), ",");
    assert.deepEqual(parseCsv("a;b\n1,5;2"), [["a", "b"], ["1,5", "2"]]);
  });
});
