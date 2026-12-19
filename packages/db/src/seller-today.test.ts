import { test } from "node:test";
import assert from "node:assert/strict";
import type { PaymentReview } from "./queries/gumapay-review";
import { extraPaymentsToConfirm } from "./queries/seller-today";

const group = (id: string, paymentState = "unpaid") => ({ order: { id, paymentState } }) as unknown as PaymentReview["ready"][number];
const line = () => ({}) as PaymentReview["review"][number];

test("Home counts payments found in statements like the To confirm tab does", () => {
  // One found, one part paid, one that fits several orders.
  assert.equal(extraPaymentsToConfirm({ ready: [group("a")], partial: [group("b")], review: [line()] }, new Set()), 3);
});

test("an order already waiting in To confirm is not counted twice", () => {
  assert.equal(extraPaymentsToConfirm({ ready: [group("a", "pending_verification")], partial: [group("b")], review: [] }, new Set(["a"])), 1);
});

test("a paid order doesn't count, and no statements means nothing extra", () => {
  assert.equal(extraPaymentsToConfirm({ ready: [group("a", "paid")], partial: [], review: [] }, new Set()), 0);
  assert.equal(extraPaymentsToConfirm({ ready: [], partial: [], review: [] }, new Set(["x"])), 0);
});
