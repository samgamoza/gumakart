import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkRemittanceMap,
  codDueBy,
  codShortCentavos,
  normalizeCodWaybill,
  normalizeRemittance,
  reconcileCod,
  suggestRemittanceMap,
  type CodExpectationFacts,
  type CodLineFacts,
  type RemittanceColumnMap,
} from "./cod";
import { readStatement } from "./statements/normalize";

const DELIVERED = new Date("2026-12-10T04:00:00Z");
const NOW = new Date("2026-12-14T04:00:00Z"); // 4 days after delivery, inside the 7-day window
const LATER = new Date("2026-12-18T04:00:00Z"); // 8 days after delivery, past it

function exp(orderId: string, extra: Partial<CodExpectationFacts> = {}): CodExpectationFacts {
  return {
    orderId,
    orderNumber: `SUN-00${orderId.replace(/\D/g, "").padStart(2, "0")}`,
    waybill: `JT${orderId.toUpperCase()}0000001`,
    expectedCentavos: 89_000,
    dueBy: codDueBy(DELIVERED, 7),
    delivery: "delivered",
    status: "expected",
    source: null,
    sellerReceived: false,
    ...extra,
  };
}
function line(id: string, waybill: string, collectedCentavos: number, extra: Partial<CodLineFacts> = {}): CodLineFacts {
  return { id, waybill, reference: null, collectedCentavos, feesCentavos: 4_500, status: "unknown", createdAt: new Date("2026-12-12T00:00:00Z"), ...extra };
}
function plan(expectations: CodExpectationFacts[], lines: CodLineFacts[], now = NOW) {
  return reconcileCod({ expectations, lines, orderPrefixes: ["SUN"], now });
}
const e1 = (p: ReturnType<typeof plan>, id: string) => p.expectations.find((e) => e.orderId === id)!;
const l1 = (p: ReturnType<typeof plan>, id: string) => p.lines.find((l) => l.lineId === id)!;

test("36c rules table", async (t) => {
  await t.test("delivered, no line, inside the window → expected", () => {
    const p = plan([exp("o1")], []);
    assert.equal(e1(p, "o1").status, "expected");
    assert.equal(e1(p, "o1").becameOverdue, false);
  });

  await t.test("line with the waybill, collected = COD amount → remitted, fees shown but not short", () => {
    const p = plan([exp("o1")], [line("l1", "JTO10000001", 89_000, { feesCentavos: 4_500 })]);
    const e = e1(p, "o1");
    assert.equal(e.status, "remitted");
    assert.equal(e.remittedCentavos, 89_000);
    assert.equal(e.feesCentavos, 4_500);
    assert.equal(e.source, "file");
    assert.equal(e.remittanceLineId, "l1");
    assert.equal(l1(p, "l1").status, "matched");
    assert.equal(codShortCentavos(89_000, e.remittedCentavos), 0);
  });

  await t.test("fees never count as short, however large", () => {
    const p = plan([exp("o1")], [line("l1", "JTO10000001", 89_000, { feesCentavos: 80_000 })]);
    assert.equal(e1(p, "o1").status, "remitted");
  });

  await t.test("collected less than the COD amount → short, with the difference", () => {
    const p = plan([exp("o1")], [line("l1", "JTO10000001", 84_000)]);
    assert.equal(e1(p, "o1").status, "short");
    assert.equal(codShortCentavos(89_000, e1(p, "o1").remittedCentavos), 5_000);
  });

  await t.test("collected more than the COD amount → remitted (over is shown, not an error)", () => {
    const p = plan([exp("o1")], [line("l1", "JTO10000001", 90_000)]);
    assert.equal(e1(p, "o1").status, "remitted");
  });

  await t.test("past the window, no line → overdue, flagged once", () => {
    const first = plan([exp("o1")], [], LATER);
    assert.equal(e1(first, "o1").status, "overdue");
    assert.equal(e1(first, "o1").becameOverdue, true);
    const again = plan([exp("o1", { status: "overdue" })], [], new Date(LATER.getTime() + 86_400_000));
    assert.equal(e1(again, "o1").status, "overdue");
    assert.equal(e1(again, "o1").becameOverdue, false, "a second run doesn't flag it again");
  });

  await t.test("exactly at the window's end is not yet overdue", () => {
    const p = plan([exp("o1")], [], codDueBy(DELIVERED, 7));
    assert.equal(e1(p, "o1").status, "expected");
  });

  await t.test("an overdue parcel whose remittance arrives becomes remitted", () => {
    const p = plan([exp("o1", { status: "overdue" })], [line("l1", "JTO10000001", 89_000)], LATER);
    assert.equal(e1(p, "o1").status, "remitted");
    assert.equal(e1(p, "o1").becameOverdue, false);
  });

  await t.test("line whose waybill matches no parcel → unknown (review)", () => {
    const p = plan([exp("o1")], [line("l9", "JTX99999999", 50_000)]);
    assert.equal(l1(p, "l9").status, "unknown");
    assert.equal(l1(p, "l9").orderId, null);
    assert.equal(e1(p, "o1").status, "expected");
  });

  await t.test("parcel failed or returned → not_due, and its line goes to review", () => {
    const p = plan([exp("o1", { delivery: "not_delivered" })], [line("l1", "JTO10000001", 89_000)], LATER);
    assert.equal(e1(p, "o1").status, "not_due");
    assert.equal(e1(p, "o1").becameOverdue, false);
    assert.equal(l1(p, "l1").status, "not_due");
    assert.equal(l1(p, "l1").orderId, "o1");
  });

  await t.test("two lines for one parcel: the older one counts, the other goes to review", () => {
    const p = plan(
      [exp("o1")],
      [
        line("l2", "JTO10000001", 89_000, { createdAt: new Date("2026-12-13T00:00:00Z") }),
        line("l1", "XX", 89_000, { reference: "SUN-0001", createdAt: new Date("2026-12-12T00:00:00Z") }),
      ]
    );
    assert.equal(e1(p, "o1").remittanceLineId, "l1");
    assert.equal(l1(p, "l2").status, "unknown");
  });

  await t.test("no waybill on the order: the order number in the line's reference links it", () => {
    const p = plan([exp("o1", { waybill: null })], [line("l1", "BAYANGO123456", 89_000, { reference: "Order SUN-0001 shirt" })]);
    assert.equal(e1(p, "o1").status, "remitted");
  });

  await t.test("two order numbers in a reference link nothing", () => {
    const p = plan([exp("o1", { waybill: null }), exp("o2", { waybill: null })], [line("l1", "BAYANGO123456", 89_000, { reference: "SUN-0001 + SUN-0002" })]);
    assert.equal(l1(p, "l1").status, "unknown");
    assert.equal(e1(p, "o1").status, "expected");
  });

  await t.test("seller's Cash received counts as remitted, even past the window", () => {
    const p = plan([exp("o1", { sellerReceived: true })], [], LATER);
    assert.equal(e1(p, "o1").status, "remitted");
    assert.equal(e1(p, "o1").source, "seller");
    assert.equal(e1(p, "o1").becameOverdue, false);
  });

  await t.test("a courier line beats the seller's tick (a short shows as short)", () => {
    const p = plan([exp("o1", { sellerReceived: true })], [line("l1", "JTO10000001", 80_000)]);
    assert.equal(e1(p, "o1").status, "short");
    assert.equal(e1(p, "o1").source, "file");
  });

  await t.test("dismissed lines stay dismissed and link nothing", () => {
    const p = plan([exp("o1")], [line("l1", "JTO10000001", 89_000, { status: "dismissed" })]);
    assert.equal(l1(p, "l1").status, "dismissed");
    assert.equal(e1(p, "o1").status, "expected");
  });

  await t.test("deleting a remittance (its line gone) puts the parcel back", () => {
    const p = plan([exp("o1", { status: "remitted", source: "file" })], [], LATER);
    assert.equal(e1(p, "o1").status, "overdue");
  });

  await t.test("same answer every time (deterministic, order of input doesn't matter)", () => {
    const es = [exp("o1"), exp("o2"), exp("o3", { delivery: "not_delivered" })];
    const ls = [line("a", "JTO10000001", 89_000), line("b", "JTO20000001", 10_000), line("c", "NOPE000000", 1)];
    const one = plan(es, ls, LATER);
    const two = plan([...es].reverse(), [...ls].reverse(), LATER);
    const sortE = (p: ReturnType<typeof plan>) => [...p.expectations].sort((x, y) => x.orderId.localeCompare(y.orderId));
    const sortL = (p: ReturnType<typeof plan>) => [...p.lines].sort((x, y) => x.lineId.localeCompare(y.lineId));
    assert.deepEqual(sortE(one), sortE(two));
    assert.deepEqual(sortL(one), sortL(two));
  });
});

test("reading a remittance report", async (t) => {
  const csv = [
    "J&T COD Remittance Report",
    "Waybill No.,COD Amount,Shipping Fee,COD Fee,Net Amount,Remittance Date,Remarks",
    "JT 7001-2345-678,\"₱890.00\",-30.00,15.00,845.00,12/20/2026,SUN-0043",
    "JT7001234569,1250,0,0,1250,12/20/2026,",
    "bad,100,0,0,100,12/20/2026,",
    "JT7001234570,abc,0,0,100,12/20/2026,",
    "JT7001234571,100,0,0,100,31/31/2026,",
    "JT-7001-2345-678,890,0,0,890,12/20/2026,again",
  ].join("\n");
  const table = readStatement(csv)!;
  const map: RemittanceColumnMap = { waybill: "Waybill No.", codAmount: "COD Amount", fees: "COD Fee", net: "Net Amount", date: "Remittance Date", reference: "Remarks", dateOrder: "mdy", amountStyle: "auto" };

  await t.test("header row found below a title, and the map suggested from header names", () => {
    assert.ok(table);
    const s = suggestRemittanceMap(table);
    assert.equal(s.waybill, "Waybill No.");
    assert.equal(s.codAmount, "COD Amount");
    assert.equal(s.net, "Net Amount");
    assert.equal(s.date, "Remittance Date");
    assert.equal(s.dateOrder, "mdy");
  });

  await t.test("lines read; waybills cleaned; bad rows skipped with a reason; a repeated waybill once", () => {
    const out = normalizeRemittance({ table, map });
    assert.ok(out.ok);
    if (!out.ok) return;
    assert.equal(out.rowsRead, 6);
    assert.deepEqual(out.lines.map((l) => l.waybill), ["JT70012345678", "JT7001234569"]);
    assert.equal(out.lines[0]!.collectedCentavos, 89_000);
    assert.equal(out.lines[0]!.feesCentavos, 1_500);
    assert.equal(out.lines[0]!.netCentavos, 84_500);
    assert.equal(out.lines[0]!.reference, "SUN-0043");
    assert.deepEqual(
      out.skipped.map((s) => s.reason),
      ["bad_waybill", "bad_amount", "bad_date", "duplicate_in_file"]
    );
  });

  await t.test("no COD column: net + fees gives what was collected", () => {
    const out = normalizeRemittance({ table, map: { ...map, codAmount: undefined } });
    assert.ok(out.ok);
    if (!out.ok) return;
    assert.equal(out.lines[0]!.collectedCentavos, 84_500 + 1_500);
  });

  await t.test("COD amount and net but no fee column: fees are the difference", () => {
    const out = normalizeRemittance({ table, map: { ...map, fees: undefined } });
    assert.ok(out.ok);
    if (!out.ok) return;
    assert.equal(out.lines[0]!.feesCentavos, 4_500);
  });

  await t.test("map problems: no waybill; net alone can't tell fees from a short; a date needs its order", () => {
    assert.deepEqual(checkRemittanceMap({ codAmount: "COD Amount", amountStyle: "auto" }, table.headers), ["missing_waybill"]);
    assert.deepEqual(checkRemittanceMap({ waybill: "Waybill No.", net: "Net Amount", amountStyle: "auto" }, table.headers), ["missing_cod_amount"]);
    assert.deepEqual(checkRemittanceMap({ waybill: "Waybill No.", codAmount: "COD Amount", date: "Remittance Date", amountStyle: "auto" }, table.headers), ["missing_date_order"]);
    assert.deepEqual(checkRemittanceMap({ waybill: "Nope", codAmount: "COD Amount", amountStyle: "auto" }, table.headers), ["unknown_column"]);
  });

  await t.test("waybill cleaning", () => {
    assert.equal(normalizeCodWaybill(" jt-7001 2345 678 "), "JT70012345678");
    assert.equal(normalizeCodWaybill("12345"), null);
    assert.equal(normalizeCodWaybill(""), null);
  });
});
