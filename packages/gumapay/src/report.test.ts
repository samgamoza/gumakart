import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RECON_COD_CATEGORIES,
  RECON_LINE_CATEGORIES,
  RECON_ORDER_CATEGORIES,
  RECON_ORDER_TO_CHECK,
  buildReconciliationReport,
  categorizeLine,
  categorizeOrder,
  reconciliationCsv,
  type ReconCodFacts,
  type ReconLineFacts,
  type ReconOrderFacts,
} from "./report";

const T = "2026-12-10T04:00:00.000Z";

function order(over: Partial<ReconOrderFacts> = {}): ReconOrderFacts {
  return {
    orderId: "o1",
    orderNumber: "SUN-0001",
    accountKind: "gcash",
    createdAt: T,
    dueCentavos: 125_000,
    paid: false,
    paidByGateway: false,
    confirmedCentavos: 0,
    proposedCentavos: 0,
    reversed: false,
    locationId: null,
    locationName: null,
    cashierId: null,
    cashierName: null,
    ...over,
  };
}

test("order categories, row by row", () => {
  assert.equal(categorizeOrder(order({ paid: true, paidByGateway: true })), "gateway");
  assert.equal(categorizeOrder(order({ paid: true, confirmedCentavos: 125_000 })), "statement");
  assert.equal(categorizeOrder(order({ paid: true, confirmedCentavos: 130_000 })), "statement");
  assert.equal(categorizeOrder(order({ paid: true })), "by_hand");
  assert.equal(categorizeOrder(order({ paid: true, confirmedCentavos: 80_000 })), "partial");
  assert.equal(categorizeOrder(order({ proposedCentavos: 125_000 })), "waiting");
  assert.equal(categorizeOrder(order({ proposedCentavos: 80_000 })), "partial");
  assert.equal(categorizeOrder(order({ confirmedCentavos: 50_000, proposedCentavos: 75_000 })), "waiting");
  assert.equal(categorizeOrder(order()), "unpaid");
  assert.equal(categorizeOrder(order({ paid: true, confirmedCentavos: 125_000, reversed: true })), "reversed");
});

test("to check: found, part paid or reversed; never an order that simply isn't paid yet", () => {
  assert.deepEqual(
    RECON_ORDER_CATEGORIES.filter((c) => RECON_ORDER_TO_CHECK.includes(c)),
    ["waiting", "partial", "reversed"]
  );
});

test("a free order (nothing due) that was paid counts as by hand, not statement", () => {
  assert.equal(categorizeOrder(order({ dueCentavos: 0, paid: true })), "by_hand");
});

test("line categories follow the line status", () => {
  const base: ReconLineFacts = { lineId: "l", accountKind: "gcash", occurredAt: T, amountCentavos: 1, status: "unmatched", providerReference: null, orderNumbers: [] };
  const cases: Array<[ReconLineFacts["status"], string]> = [
    ["matched", "matched"],
    ["proposed", "waiting"],
    ["partial", "partial"],
    ["ambiguous", "review"],
    ["unmatched", "unmatched"],
    ["ignored", "ignored"],
    ["reversed", "reversed"],
  ];
  for (const [status, want] of cases) assert.equal(categorizeLine({ ...base, status }), want);
});

// Small deterministic PRNG so a failure can be replayed.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
const int = (r: () => number, max: number) => Math.floor(r() * max);

function randomFixture(seed: number) {
  const r = rng(seed);
  const branches = [null, ["b1", "Main"], ["b2", "Angeles"]] as const;
  const cashiers = [null, ["c1", "Ana"], ["c2", "Ben"]] as const;
  const orders: ReconOrderFacts[] = Array.from({ length: int(r, 60) }, (_, i) => {
    const due = int(r, 500_000);
    const b = pick(r, branches);
    const c = b ? pick(r, cashiers) : null;
    return order({
      orderId: `o${i}`,
      orderNumber: `SUN-${String(i).padStart(4, "0")}`,
      accountKind: pick(r, ["gcash", "maya", "bank", null] as const),
      dueCentavos: due,
      paid: r() < 0.5,
      paidByGateway: r() < 0.15,
      confirmedCentavos: r() < 0.4 ? int(r, due + 1) : 0,
      proposedCentavos: r() < 0.3 ? int(r, due + 1) : 0,
      reversed: r() < 0.05,
      locationId: b ? b[0] : null,
      locationName: b ? b[1] : null,
      cashierId: c ? c[0] : null,
      cashierName: c ? c[1] : null,
    });
  });
  const statuses = ["unmatched", "proposed", "partial", "matched", "ambiguous", "ignored", "reversed"] as const;
  const lines: ReconLineFacts[] = Array.from({ length: int(r, 60) }, (_, i) => ({
    lineId: `l${i}`,
    accountKind: pick(r, ["gcash", "maya", "bank"] as const),
    occurredAt: T,
    amountCentavos: 1 + int(r, 300_000),
    status: pick(r, statuses),
    providerReference: r() < 0.5 ? `REF${i}` : null,
    orderNumbers: [],
  }));
  const cod: ReconCodFacts[] = Array.from({ length: int(r, 40) }, (_, i) => {
    const expected = int(r, 300_000);
    const status = pick(r, RECON_COD_CATEGORIES);
    const remitted = status === "remitted" ? expected + int(r, 100) : status === "short" ? int(r, expected) : null;
    return {
      orderId: `c${i}`,
      orderNumber: `SUN-9${i}`,
      courier: "jnt",
      waybill: `JT${i}`,
      deliveredAt: T,
      expectedCentavos: expected,
      remittedCentavos: remitted,
      feesCentavos: remitted === null ? null : int(r, 5_000),
      status,
      locationId: null,
      locationName: null,
    };
  });
  return { orders, lines, cod };
}

test("property: every total equals the sum of its rows, and branch/cashier splits add up (500 random shops)", () => {
  for (let seed = 1; seed <= 500; seed++) {
    const f = randomFixture(seed);
    const rep = buildReconciliationReport({ period: { from: new Date(T), to: new Date(T) }, account: null, locationId: null, ...f });
    const t = rep.totals;

    for (const k of RECON_ORDER_CATEGORIES) {
      const rows = rep.rows.orders.filter((o) => o.category === k);
      assert.equal(t.orders[k].count, rows.length, `seed ${seed} orders ${k} count`);
      assert.equal(t.orders[k].centavos, rows.reduce((s, o) => s + o.dueCentavos, 0), `seed ${seed} orders ${k} sum`);
    }
    assert.equal(t.orders.all.count, f.orders.length);
    assert.equal(t.orders.all.centavos, RECON_ORDER_CATEGORIES.reduce((s, k) => s + t.orders[k].centavos, 0));

    for (const k of RECON_LINE_CATEGORIES) {
      const rows = rep.rows.lines.filter((l) => l.category === k);
      assert.equal(t.lines[k].count, rows.length, `seed ${seed} lines ${k}`);
      assert.equal(t.lines[k].centavos, rows.reduce((s, l) => s + l.amountCentavos, 0));
    }
    assert.equal(t.lines.all.centavos, f.lines.reduce((s, l) => s + l.amountCentavos, 0));

    for (const k of RECON_COD_CATEGORIES) {
      const rows = rep.rows.cod.filter((c) => c.status === k);
      assert.equal(t.cod[k].count, rows.length, `seed ${seed} cod ${k}`);
      assert.equal(t.cod[k].centavos, rows.reduce((s, c) => s + c.expectedCentavos, 0));
    }
    assert.equal(t.cod.remittedCentavos, rep.rows.cod.reduce((s, c) => s + (c.remittedCentavos ?? 0), 0));
    assert.equal(t.cod.shortCentavos, rep.rows.cod.reduce((s, c) => s + c.shortCentavos, 0));
    for (const c of rep.rows.cod) assert.ok(c.shortCentavos >= 0 && (c.status === "short" || c.shortCentavos === 0));

    // Branches cover every order exactly once; cashiers cover exactly the orders that have one.
    for (const k of [...RECON_ORDER_CATEGORIES, "all" as const]) {
      assert.equal(rep.byBranch.reduce((s, g) => s + g.orders[k].count, 0), t.orders[k].count, `seed ${seed} branch ${k}`);
      assert.equal(rep.byBranch.reduce((s, g) => s + g.orders[k].centavos, 0), t.orders[k].centavos);
    }
    const withCashier = rep.rows.orders.filter((o) => o.cashierId !== null);
    assert.equal(rep.byCashier.reduce((s, g) => s + g.orders.all.count, 0), withCashier.length);
  }
});

test("the report survives a JSON round trip unchanged (a saved run reads back the same)", () => {
  const f = randomFixture(42);
  const rep = buildReconciliationReport({ period: { from: new Date(T), to: new Date(T) }, account: "gcash", locationId: null, ...f });
  const back = JSON.parse(JSON.stringify(rep));
  assert.deepEqual(back, rep);
  assert.equal(reconciliationCsv(back), reconciliationCsv(rep));
});

test("branch groups: named branches by name, online last", () => {
  const rep = buildReconciliationReport({
    period: { from: new Date(T), to: new Date(T) },
    account: null,
    locationId: null,
    orders: [order({ orderId: "a" }), order({ orderId: "b", locationId: "z", locationName: "Zambales" }), order({ orderId: "c", locationId: "a", locationName: "Angeles" })],
    lines: [],
    cod: [],
  });
  assert.deepEqual(
    rep.byBranch.map((g) => g.label),
    ["Angeles", "Zambales", "Online and chat"]
  );
});

test("CSV: totals block, one row per item, pesos as plain numbers, formula cells defused", () => {
  const rep = buildReconciliationReport({
    period: { from: new Date(T), to: new Date(T) },
    account: null,
    locationId: null,
    orders: [order({ paid: true, confirmedCentavos: 125_000 })],
    lines: [{ lineId: "l1", accountKind: "gcash", occurredAt: T, amountCentavos: 125_000, status: "matched", providerReference: "=HYPERLINK(\"x\")", orderNumbers: ["SUN-0001"] }],
    cod: [],
  });
  const csv = reconciliationCsv(rep);
  const rows = csv.trim().split("\r\n");
  assert.equal(rows[0], "section,status,order_number,date,account,amount,found_or_remitted,fees,branch,cashier,courier,waybill,reference");
  assert.equal(rows.length, 1 + RECON_ORDER_CATEGORIES.length + RECON_LINE_CATEGORIES.length + RECON_COD_CATEGORIES.length + 2);
  assert.ok(rows.includes("order,Confirmed from a statement,SUN-0001,2026-12-10,gcash,1250.00,1250.00,,,,,,"));
  const line = rows.find((r) => r.startsWith("statement_line"))!;
  assert.ok(line.endsWith(`"'=HYPERLINK(""x"")"`), line);
});

test("Manila date: a payment at 23:30 Manila on Dec 9 is dated Dec 9", () => {
  const rep = buildReconciliationReport({
    period: { from: new Date(T), to: new Date(T) },
    account: null,
    locationId: null,
    orders: [order({ createdAt: "2026-12-09T15:30:00.000Z" })],
    lines: [],
    cod: [],
  });
  assert.ok(reconciliationCsv(rep).includes(",SUN-0001,2026-12-09,"));
});
