import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { looksLikeTransactionId, normalizeReference, normalizeStatement, readStatement, suggestColumnMap } from "./normalize";
import type { ColumnMap } from "./types";

// Anonymised shape of a wallet export: signed amounts, a type column, a reference and a message.
const WALLET = `Account: 0917•••4417
Date,Type,Description,Reference No.,Amount,Balance
2026-12-18 14:14:05,Received,From ANA D. msg: SUN-0043,1023456789012,1250.00,5250.00
2026-12-18 15:00:00,Sent,Meralco bill,2023456789012,2000.00,3250.00
2026-12-18 16:00:00,Sent,Salary to helper,3023456789012,5000.00,-1750.00
2026-12-19 09:00:00,Sent,Reversal of 1023456789012,1023456789012,1250.00,-3000.00
2026-12-19 10:00:00,Received,From BEN,INSTAPAY,800.00,-2200.00
2026-12-19 11:00:00,Received,From CARLA,abc,oops,-2200.00
2026-02-30 11:00:00,Received,From DAN,4023456789012,100.00,-2100.00
`;

const walletMap: ColumnMap = {
  date: "Date",
  direction: "Type",
  description: "Description",
  reference: "Reference No.",
  amount: "Amount",
  balance: "Balance",
  dateOrder: "ymd",
  amountStyle: "auto",
};

async function run(text: string, map: ColumnMap, known?: Set<string>) {
  const table = readStatement(text);
  assert.ok(table);
  return normalizeStatement({ table, map, accountKey: "gcash", knownInboundReferences: known });
}

describe("readStatement + suggestColumnMap", () => {
  it("skips a title block above the table and guesses the columns", () => {
    const table = readStatement(WALLET);
    assert.ok(table);
    assert.deepEqual(table.headers, ["Date", "Type", "Description", "Reference No.", "Amount", "Balance"]);
    const map = suggestColumnMap(table);
    assert.equal(map.date, "Date");
    assert.equal(map.direction, "Type");
    assert.equal(map.reference, "Reference No.");
    assert.equal(map.amount, "Amount");
    assert.equal(map.balance, "Balance");
    assert.equal(map.description, "Description");
    assert.equal(map.dateOrder, "ymd");
  });
  it("prefers credit/debit columns over an amount column", () => {
    const table = readStatement("Posting Date,Particulars,Debit,Credit,Running Balance\n12/18/2026,X,,100.00,100.00");
    assert.ok(table);
    const map = suggestColumnMap(table);
    assert.equal(map.credit, "Credit");
    assert.equal(map.debit, "Debit");
    assert.equal(map.amount, undefined);
    assert.equal(map.balance, "Running Balance");
  });
});

describe("normalizeStatement", () => {
  it("keeps incoming lines and reversals, drops personal outgoing lines, skips unreadable rows", async () => {
    const out = await run(WALLET, walletMap);
    assert.ok(out.ok);
    assert.equal(out.rowsRead, 7);
    assert.equal(out.outgoingDropped, 2); // Meralco + salary never stored
    assert.deepEqual(out.skipped, [
      { row: 7, reason: "bad_amount" },
      { row: 8, reason: "bad_date" },
    ]);
    assert.deepEqual(
      out.lines.map((l) => [l.direction, l.amountCentavos, l.providerReference]),
      [
        ["in", 125000, "1023456789012"],
        ["out", 125000, "1023456789012"],
        ["in", 80000, null],
      ]
    );
    // "INSTAPAY" is not a transaction id: kept in the memo, not as a unique reference.
    assert.equal(out.lines[2]!.memo, "From BEN · INSTAPAY");
    assert.equal(out.lines[0]!.occurredAt.toISOString(), "2026-12-18T06:14:05.000Z");
    assert.equal(out.periodStart?.toISOString(), "2026-12-18T06:14:05.000Z");
  });

  it("keeps an outgoing line that reverses a payment from an earlier file", async () => {
    const text = "Date,Type,Description,Reference No.,Amount\n2026-12-20,Sent,Transfer,1023456789012,1250.00";
    const map = { ...walletMap, balance: undefined };
    const without = await run(text, map);
    const withKnown = await run(text, map, new Set(["1023456789012"]));
    assert.ok(without.ok && withKnown.ok);
    assert.equal(without.lines.length, 0);
    assert.equal(withKnown.lines.length, 1);
  });

  it("gives the same hashes on a re-upload, and keeps two identical payments in one file", async () => {
    const text = "Date,Description,Credit,Debit\n2026-12-18 10:00,GCash in,500.00,\n2026-12-18 10:00,GCash in,500.00,\n";
    const map: ColumnMap = { date: "Date", description: "Description", credit: "Credit", debit: "Debit", dateOrder: "ymd", amountStyle: "auto" };
    const a = await run(text, map);
    const b = await run(text, map);
    assert.ok(a.ok && b.ok);
    assert.equal(a.lines.length, 2);
    assert.notEqual(a.lines[0]!.lineHash, a.lines[1]!.lineHash);
    assert.deepEqual(a.lines.map((l) => l.lineHash), b.lines.map((l) => l.lineHash));
  });

  it("refuses a single unsigned amount column with no direction", async () => {
    const out = await run("Date,Amount,Ref\n2026-12-18,100.00,X\n2026-12-18,200.00,Y", { date: "Date", amount: "Amount", dateOrder: "ymd", amountStyle: "auto" });
    assert.deepEqual(out, { ok: false, problem: "cannot_tell_direction" });
  });

  it("reports map problems before reading rows", async () => {
    const out = await run(WALLET, { ...walletMap, date: "When" });
    assert.deepEqual(out, { ok: false, problem: "unknown_column" });
  });

  it("refuses files over the row limit", async () => {
    const rows = Array.from({ length: 5001 }, () => "2026-12-18,Received,x,1023456789012,1.00").join("\n");
    const out = await run(`Date,Type,Description,Reference No.,Amount\n${rows}`, { ...walletMap, balance: undefined });
    assert.deepEqual(out, { ok: false, problem: "too_many_rows" });
  });

  it("keeps only the last 4 digits of a counterparty number", async () => {
    const out = await run("Date,Type,Amount,Sender Number,Name\n2026-12-18,CR,10.00,0917-555-1234,Ana", {
      date: "Date", direction: "Type", amount: "Amount", counterpartyAccount: "Sender Number", name: "Name", dateOrder: "ymd", amountStyle: "auto",
    });
    assert.ok(out.ok);
    assert.equal(out.lines[0]!.counterpartyLast4, "1234");
    assert.equal(out.lines[0]!.counterpartyName, "Ana");
  });
});

describe("references", () => {
  it("normalises and tells ids from words", () => {
    assert.equal(normalizeReference(" 1023 456-789 012 "), "1023456789012");
    assert.equal(normalizeReference(""), null);
    assert.equal(looksLikeTransactionId("1023456789012"), true);
    assert.equal(looksLikeTransactionId("INSTAPAY"), false);
    assert.equal(looksLikeTransactionId("AB12"), false);
  });
});
