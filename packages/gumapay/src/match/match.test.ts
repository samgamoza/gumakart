import assert from "node:assert/strict";
import { test } from "node:test";
import { matchPayments, type MatchInput, type MatchLine, type MatchOrder } from "./match";
import { findOrderKeys, matchableReference, orderNumberKey } from "./order-ref";

const T0 = new Date("2026-12-18T06:00:00Z"); // 2:00 PM Manila
const mins = (n: number) => new Date(T0.getTime() + n * 60_000);

function line(id: string, amountCentavos: number, extra: Partial<MatchLine> = {}): MatchLine {
  return { id, accountKind: "gcash", direction: "in", amountCentavos, occurredAt: mins(10), providerReference: null, memo: null, ...extra };
}
function order(id: string, orderNumber: string, dueCentavos: number, extra: Partial<MatchOrder> = {}): MatchOrder {
  return { id, orderNumber, accountKind: "gcash", state: "open", dueCentavos, createdAt: T0, proofReferences: [], ...extra };
}
function run(partial: Partial<MatchInput>) {
  return matchPayments({ openLines: [], settledLines: [], orders: [], allocations: [], rejectedPairs: [], ...partial });
}
const stateOf = (plan: ReturnType<typeof run>, id: string) => plan.lines.find((l) => l.lineId === id);

test("order numbers in memos", async (t) => {
  await t.test("keys ignore case, spaces, dashes and leading zeros", () => {
    assert.equal(orderNumberKey("SUN-0043"), "SUN#43");
    assert.equal(orderNumberKey("sun 43"), "SUN#43");
    assert.equal(orderNumberKey("SUN0043"), "SUN#43");
    assert.equal(orderNumberKey("12345"), null);
    for (const memo of ["sun0043", "SUN 43", "Order #SUN-43 po", "bayad sa sun-0043", "SUN_0043"]) {
      assert.deepEqual(findOrderKeys(memo, ["SUN"]), ["SUN#43"], memo);
    }
  });
  await t.test("only this shop's prefix, and not inside longer words or numbers", () => {
    assert.deepEqual(findOrderKeys("ORDER 43", ["ORD"]), []);
    assert.deepEqual(findOrderKeys("TSUN43", ["SUN"]), []);
    assert.deepEqual(findOrderKeys("SUN-0043", ["MAR"]), []);
    assert.deepEqual(findOrderKeys("SUN 43123456789", ["SUN"]), [], "eight digits is a reference, not an order");
  });
  await t.test("digit-only prefixes need a separator", () => {
    assert.deepEqual(findOrderKeys("ref 1230043", ["123"]), []);
    assert.deepEqual(findOrderKeys("123-0043", ["123"]), ["123#43"]);
  });
  await t.test("two order numbers are both returned, in order", () => {
    assert.deepEqual(findOrderKeys("SUN-44 and SUN-0043", ["SUN"]), ["SUN#44", "SUN#43"]);
  });
  await t.test("references compare loosely", () => {
    assert.equal(matchableReference("1023 456 789"), "1023456789");
    assert.equal(matchableReference("abc"), null);
  });
});

test("matching rules (spec 36b table)", async (t) => {
  await t.test("order number + amount = due → proposed", () => {
    const plan = run({ openLines: [line("L1", 125000, { memo: "SUN-0043" })], orders: [order("O1", "SUN-0043", 125000)] });
    assert.deepEqual(stateOf(plan, "L1"), { lineId: "L1", state: "proposed", reviewReason: null, orderIds: ["O1"] });
    assert.deepEqual(plan.proposals, [{ lineId: "L1", orderId: "O1", amountCentavos: 125000, rule: "order_ref_amount" }]);
  });

  await t.test("order number in the reference column also counts", () => {
    const plan = run({ openLines: [line("L1", 125000, { providerReference: "SUN0043" })], orders: [order("O1", "SUN-0043", 125000)] });
    assert.equal(stateOf(plan, "L1")?.state, "proposed");
  });

  await t.test("order number, amount < due → partial, order untouched", () => {
    const plan = run({ openLines: [line("L1", 80000, { memo: "sun 43" })], orders: [order("O1", "SUN-0043", 125000)] });
    assert.equal(stateOf(plan, "L1")?.state, "partial");
    assert.deepEqual(plan.proposals, [{ lineId: "L1", orderId: "O1", amountCentavos: 80000, rule: "order_ref_partial" }]);
  });

  await t.test("two lines adding up to the amount due → both proposed together", () => {
    const plan = run({
      openLines: [line("L1", 80000, { memo: "SUN-43", occurredAt: mins(5) }), line("L2", 45000, { memo: "SUN-43 balance", occurredAt: mins(90) })],
      orders: [order("O1", "SUN-0043", 125000)],
    });
    assert.equal(stateOf(plan, "L1")?.state, "proposed");
    assert.equal(stateOf(plan, "L2")?.state, "proposed");
    assert.deepEqual(plan.proposals.map((p) => p.rule), ["order_ref_split", "order_ref_split"]);
  });

  await t.test("partial then remainder in a later run: proposed only once the sum equals the due", () => {
    const orders = [order("O1", "SUN-0043", 125000)];
    const first = run({ openLines: [line("L1", 80000, { memo: "SUN-43" })], orders });
    assert.equal(stateOf(first, "L1")?.state, "partial");
    const second = run({
      openLines: [line("L1", 80000, { memo: "SUN-43" }), line("L2", 45000, { memo: "SUN-43", occurredAt: mins(200) })],
      orders,
      allocations: [{ lineId: "L1", orderId: "O1", amountCentavos: 80000, rule: "order_ref_partial", outcome: "proposed" }],
    });
    assert.equal(stateOf(second, "L1")?.state, "proposed");
    assert.equal(stateOf(second, "L2")?.state, "proposed");
  });

  await t.test("order number, amount > due → proposed with the overpayment noted", () => {
    const plan = run({ openLines: [line("L1", 130000, { memo: "SUN-0043" })], orders: [order("O1", "SUN-0043", 125000)] });
    assert.equal(stateOf(plan, "L1")?.state, "proposed");
    assert.equal(stateOf(plan, "L1")?.overCentavos, 5000);
    assert.equal(plan.proposals[0]?.rule, "order_ref_over");
  });

  await t.test("buyer paid twice: the first payment is proposed, the second goes to review", () => {
    const plan = run({
      openLines: [line("L1", 125000, { memo: "SUN-43", occurredAt: mins(5) }), line("L2", 125000, { memo: "SUN-43", occurredAt: mins(6) })],
      orders: [order("O1", "SUN-0043", 125000)],
    });
    assert.equal(stateOf(plan, "L1")?.state, "proposed");
    assert.deepEqual(stateOf(plan, "L2"), { lineId: "L2", state: "ambiguous", reviewReason: "extra_payment", orderIds: ["O1"] });
  });

  await t.test("several lines over the due that don't split cleanly → review", () => {
    const plan = run({
      openLines: [line("L1", 100000, { memo: "SUN-43", occurredAt: mins(5) }), line("L2", 50000, { memo: "SUN-43", occurredAt: mins(6) })],
      orders: [order("O1", "SUN-0043", 125000)],
    });
    assert.equal(stateOf(plan, "L1")?.reviewReason, "over_split");
    assert.equal(stateOf(plan, "L2")?.reviewReason, "over_split");
    assert.equal(plan.proposals.length, 0);
  });

  await t.test("no order number, reference = the buyer's screenshot reference → proposed", () => {
    const plan = run({
      openLines: [line("L1", 125000, { providerReference: "1023456789" })],
      orders: [order("O1", "SUN-0043", 125000, { proofReferences: ["1023 456 789"] })],
    });
    assert.equal(stateOf(plan, "L1")?.state, "proposed");
    assert.equal(plan.proposals[0]?.rule, "proof_reference");
  });

  await t.test("a screenshot reference shared by two open orders → review", () => {
    const plan = run({
      openLines: [line("L1", 125000, { providerReference: "1023456789" })],
      orders: [order("O1", "SUN-0043", 125000, { proofReferences: ["1023456789"] }), order("O2", "SUN-0044", 125000, { proofReferences: ["1023456789"] })],
    });
    assert.equal(stateOf(plan, "L1")?.reviewReason, "proof_ref_many");
  });

  await t.test("amount = due, no reference, one candidate order in the 72 h before → review with one suggestion", () => {
    const plan = run({ openLines: [line("L1", 125000)], orders: [order("O1", "SUN-0043", 125000)] });
    assert.deepEqual(stateOf(plan, "L1"), { lineId: "L1", state: "ambiguous", reviewReason: "amount_only_one", orderIds: ["O1"] });
    assert.equal(plan.proposals.length, 0, "an amount alone never makes a proposal");
  });

  await t.test("amount-only: orders outside the window, on another account or already claimed are not candidates", () => {
    const plan = run({
      openLines: [line("L1", 125000, { occurredAt: mins(10) })],
      orders: [
        order("Old", "SUN-0040", 125000, { createdAt: new Date(T0.getTime() - 73 * 3_600_000) }),
        order("Later", "SUN-0041", 125000, { createdAt: mins(60) }),
        order("Maya", "SUN-0042", 125000, { accountKind: "maya" }),
      ],
    });
    assert.equal(stateOf(plan, "L1")?.state, "unmatched");
  });

  await t.test("amount matches more than one open order → review listing all of them", () => {
    const plan = run({ openLines: [line("L1", 125000)], orders: [order("O1", "SUN-0043", 125000), order("O2", "SUN-0044", 125000)] });
    assert.deepEqual(stateOf(plan, "L1"), { lineId: "L1", state: "ambiguous", reviewReason: "amount_only_many", orderIds: ["O1", "O2"] });
  });

  await t.test("order number of an already paid or cancelled order → review", () => {
    const paid = run({ openLines: [line("L1", 125000, { memo: "SUN-43" })], orders: [order("O1", "SUN-0043", 125000, { state: "paid" })] });
    assert.deepEqual(stateOf(paid, "L1"), { lineId: "L1", state: "ambiguous", reviewReason: "order_closed", orderIds: ["O1"] });
    const cancelled = run({ openLines: [line("L1", 125000, { memo: "SUN-43" })], orders: [order("O1", "SUN-0043", 125000, { state: "cancelled" })] });
    assert.equal(stateOf(cancelled, "L1")?.reviewReason, "order_closed");
  });

  await t.test("a memo naming two order numbers → review", () => {
    const plan = run({
      openLines: [line("L1", 250000, { memo: "SUN-43 + SUN-44" })],
      orders: [order("O1", "SUN-0043", 125000), order("O2", "SUN-0044", 125000)],
    });
    assert.deepEqual(stateOf(plan, "L1"), { lineId: "L1", state: "ambiguous", reviewReason: "two_orders_named", orderIds: ["O1", "O2"] });
  });

  await t.test("an outgoing line reversing an open payment: both lines reversed, no proposal", () => {
    const plan = run({
      openLines: [
        line("L1", 125000, { memo: "SUN-43", providerReference: "1023456789" }),
        line("R1", 125000, { direction: "out", providerReference: "1023456789", memo: "Reversal", occurredAt: mins(600) }),
      ],
      orders: [order("O1", "SUN-0043", 125000)],
    });
    assert.equal(stateOf(plan, "L1")?.state, "reversed");
    assert.deepEqual(stateOf(plan, "R1"), { lineId: "R1", state: "reversed", reviewReason: null, orderIds: [], reversesLineId: "L1" });
    assert.equal(plan.proposals.length, 0);
  });

  await t.test("an outgoing line reversing a confirmed payment flags it and changes nothing else", () => {
    const plan = run({
      openLines: [line("R1", 125000, { direction: "out", providerReference: "1023456789", occurredAt: mins(600) })],
      settledLines: [{ ...line("L1", 125000, { providerReference: "1023456789" }), status: "matched" }],
      orders: [order("O1", "SUN-0043", 125000, { state: "paid" })],
    });
    assert.deepEqual(plan.reversedSettledLineIds, ["L1"]);
    assert.equal(stateOf(plan, "R1")?.reversesLineId, "L1");
    assert.equal(plan.proposals.length, 0);
  });

  await t.test("reversals we can't tie to a payment, or for a different amount → review", () => {
    const unlinked = run({ openLines: [line("R1", 125000, { direction: "out", memo: "Refund" })] });
    assert.equal(stateOf(unlinked, "R1")?.reviewReason, "reversal_unlinked");
    const partial = run({
      openLines: [line("R1", 5000, { direction: "out", providerReference: "1023456789" })],
      settledLines: [{ ...line("L1", 125000, { providerReference: "1023456789" }), status: "matched" }],
    });
    assert.equal(stateOf(partial, "R1")?.reviewReason, "partial_reversal");
    assert.deepEqual(partial.reversedSettledLineIds, []);
  });

  await t.test("a line already allocated (confirmed or linked by the seller) is never re-used", () => {
    const plan = run({
      openLines: [line("L1", 125000, { memo: "SUN-44" })],
      orders: [order("O1", "SUN-0043", 125000), order("O2", "SUN-0044", 125000)],
      allocations: [{ lineId: "L1", orderId: "O1", amountCentavos: 125000, rule: "manual", outcome: "proposed" }],
    });
    assert.equal(stateOf(plan, "L1"), undefined, "the kept line gets no new outcome");
    assert.equal(plan.proposals.length, 0);
  });

  await t.test("a seller-linked payment counts towards the order: a second full payment is extra", () => {
    const plan = run({
      openLines: [line("L1", 125000, { memo: "manual" }), line("L2", 125000, { memo: "SUN-43" })],
      orders: [order("O1", "SUN-0043", 125000)],
      allocations: [{ lineId: "L1", orderId: "O1", amountCentavos: 125000, rule: "manual", outcome: "proposed" }],
    });
    assert.equal(stateOf(plan, "L2")?.reviewReason, "extra_payment");
  });

  await t.test("a pair the seller rejected is never proposed again", () => {
    const plan = run({
      openLines: [line("L1", 125000, { memo: "SUN-43" })],
      orders: [order("O1", "SUN-0043", 125000)],
      rejectedPairs: [{ lineId: "L1", orderId: "O1" }],
    });
    assert.equal(stateOf(plan, "L1")?.reviewReason, "rejected_by_seller");
    assert.equal(plan.proposals.length, 0);
    const amountOnly = run({ openLines: [line("L1", 125000)], orders: [order("O1", "SUN-0043", 125000)], rejectedPairs: [{ lineId: "L1", orderId: "O1" }] });
    assert.equal(stateOf(amountOnly, "L1")?.state, "unmatched");
  });

  await t.test("an order with a proposal is not suggested for another amount-only line", () => {
    const plan = run({
      openLines: [line("L1", 125000, { memo: "SUN-43" }), line("L2", 125000)],
      orders: [order("O1", "SUN-0043", 125000)],
    });
    assert.equal(stateOf(plan, "L1")?.state, "proposed");
    assert.equal(stateOf(plan, "L2")?.state, "unmatched");
  });

  await t.test("the same input gives the same plan (safe to run every 5 minutes)", () => {
    const input: MatchInput = {
      openLines: [line("L2", 45000, { memo: "SUN-43", occurredAt: mins(90) }), line("L1", 80000, { memo: "SUN-43" }), line("L3", 99900)],
      settledLines: [],
      orders: [order("O1", "SUN-0043", 125000), order("O2", "SUN-0044", 99900)],
      allocations: [],
      rejectedPairs: [],
    };
    assert.deepEqual(matchPayments(input), matchPayments({ ...input, openLines: [...input.openLines].reverse() }));
  });
});
