import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";

/**
 * Phase 36 boundary (docs/PHASE-36-GUMAPAY-SPEC.md, decision B and the money boundary):
 * - the matcher, the cron and the engine never mark an order paid or call an order action;
 * - no GumaPay code writes orders, wallets, payouts or ledger entries;
 * - the only GumaPay code that confirms a payment is the seller's decision, as source "seller".
 * - COD reconciliation (36c) never changes an order: delivered COD stays paid (decision D3).
 * - the reconciliation report and GumaPay webhook events (36d) only read orders and payments.
 */
const ROOT = join(import.meta.dirname, "..", "..", "..");
const QUERIES = join(import.meta.dirname, "queries");

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function engineFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return engineFiles(full);
    return name.endsWith(".ts") && !name.endsWith(".test.ts") ? [full] : [];
  });
}

const ORDER_ACTION = /applyOrderAction|confirm_payment|confirmManualOrderPayment|confirmStatementPayment|markOrderPaid/;
const MONEY_WRITE = /\.(update|insert|delete)\((orders|tenantWallets|tenantPayouts|walletLedgerEntries)\)/;
const PAYMENT_ROW_WRITE = /\.(update|insert|delete)\(paymentTransactions\)/;

describe("GumaPay boundary", () => {
  const noConfirm = [
    join(QUERIES, "gumapay-matching.ts"),
    join(QUERIES, "gumapay-review.ts"),
    join(QUERIES, "gumapay-statements.ts"),
    join(QUERIES, "gumapay-qrph.ts"),
    join(QUERIES, "gumapay-cod.ts"),
    join(QUERIES, "gumapay-reconciliation.ts"),
    join(QUERIES, "gumapay-events.ts"),
    ...engineFiles(join(ROOT, "apps", "admin", "app", "api", "gumapay", "reconciliation")),
    join(ROOT, "apps", "admin", "app", "api", "cron", "gumapay", "route.ts"),
    join(ROOT, "apps", "admin", "app", "api", "cron", "gumapay-cod-alerts", "route.ts"),
    ...engineFiles(join(ROOT, "apps", "admin", "app", "api", "gumapay", "cod")),
    ...engineFiles(join(ROOT, "packages", "gumapay", "src")),
  ];

  it("the matcher, the cron and the engine never call an order action", () => {
    const hits = noConfirm.filter((f) => ORDER_ACTION.test(read(f))).map((f) => relative(ROOT, f));
    assert.deepEqual(hits, []);
  });

  it("they never write orders, payment rows, wallets, payouts or ledger entries", () => {
    const hits = noConfirm
      .filter((f) => MONEY_WRITE.test(read(f)) || PAYMENT_ROW_WRITE.test(read(f)))
      .map((f) => relative(ROOT, f));
    assert.deepEqual(hits, []);
  });

  it("COD reconciliation never sets an order's payment, order or delivery state", () => {
    const source = read(join(QUERIES, "gumapay-cod.ts"));
    assert.ok(!/(paymentState|orderState|fulfillmentState|paidAt)\s*:\s*["']/.test(source));
    assert.ok(!/\bset\(\s*\{[^}]*(paymentState|orderState|fulfillmentState)/.test(source));
  });

  it("the seller's decisions confirm only through confirm_payment as the seller, and never touch wallets", () => {
    const source = read(join(QUERIES, "gumapay-decisions.ts"));
    assert.ok(!MONEY_WRITE.test(source), "decisions must not write orders or wallets directly");
    const actions = [...source.matchAll(/action:\s*\{\s*type:\s*"([a-z_]+)"/g)].map((m) => m[1]);
    assert.deepEqual(actions, ["confirm_payment"]);
    const sources = [...source.matchAll(/source:\s*"([a-z]+)"/g)].map((m) => m[1]);
    assert.deepEqual(sources, ["seller"]);
  });
});
