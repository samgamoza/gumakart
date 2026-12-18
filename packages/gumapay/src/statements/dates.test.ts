import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inferDateOrder, parseStatementDate } from "./dates";

const iso = (d: Date | null) => d?.toISOString() ?? null;

describe("parseStatementDate (Asia/Manila unless stated)", () => {
  it("reads common PH export formats", () => {
    assert.equal(iso(parseStatementDate("2026-12-18 14:14:05", "ymd")), "2026-12-18T06:14:05.000Z");
    assert.equal(iso(parseStatementDate("12/18/2026 2:14 PM", "mdy")), "2026-12-18T06:14:00.000Z");
    assert.equal(iso(parseStatementDate("18/12/2026", "dmy")), "2026-12-17T16:00:00.000Z");
    assert.equal(iso(parseStatementDate("Dec 18, 2026 12:05 AM", "mdy")), "2026-12-17T16:05:00.000Z");
    assert.equal(iso(parseStatementDate("18 Dec 2026", "dmy")), "2026-12-17T16:00:00.000Z");
    assert.equal(iso(parseStatementDate("18-Sept-26", "dmy")), "2026-09-17T16:00:00.000Z");
    assert.equal(iso(parseStatementDate("2026-12-18T06:14:05Z", "ymd")), "2026-12-18T06:14:05.000Z");
  });
  it("uses a separate time cell", () => {
    assert.equal(iso(parseStatementDate("2026-12-18", "ymd", "14:14")), "2026-12-18T06:14:00.000Z");
    assert.equal(parseStatementDate("2026-12-18", "ymd", "later"), null);
  });
  it("rejects impossible dates", () => {
    for (const t of ["2026-02-30", "13/13/2026", "", "yesterday", "2026-12-18 25:00"]) {
      assert.equal(parseStatementDate(t, "mdy"), null, t);
    }
  });
});

describe("inferDateOrder", () => {
  it("decides from days above 12", () => {
    assert.equal(inferDateOrder(["12/18/2026", "12/01/2026"]), "mdy");
    assert.equal(inferDateOrder(["18/12/2026", "01/12/2026"]), "dmy");
    assert.equal(inferDateOrder(["2026-12-18"]), "ymd");
    assert.equal(inferDateOrder(["Dec 18, 2026"]), "ymd");
  });
  it("says ambiguous when every sample reads both ways", () => {
    assert.equal(inferDateOrder(["01/02/2026", "03/04/2026"]), "ambiguous");
  });
});
