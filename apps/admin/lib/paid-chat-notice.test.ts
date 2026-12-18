import { test } from "node:test";
import assert from "node:assert/strict";
import { paidChatNotice } from "./paid-chat-notice";

test("delivery order: paid, order number, packing next", () => {
  const text = paidChatNotice({ orderNumber: "SUN-0043", deliveryType: "delivery", buyerName: "Maria Dela Cruz" });
  assert.equal(text, "Paid ✅, salamat po Maria! Natanggap na namin ang bayad para sa order SUN-0043. Packing na po, sasabihan ka namin pag naipadala na.");
});

test("pickup order says ready for pickup, and works without a name", () => {
  const text = paidChatNotice({ orderNumber: "SUN-0044", deliveryType: "pickup", buyerName: null });
  assert.ok(text.startsWith("Paid ✅, salamat po! "));
  assert.ok(text.includes("ready na for pickup"));
});

test("never mentions a reversal, a refund or an amount still owed", () => {
  for (const deliveryType of ["delivery", "pickup", null]) {
    const text = paidChatNotice({ orderNumber: "SUN-1", deliveryType }).toLowerCase();
    assert.ok(!/revers|refund|kulang|pa po ang/.test(text), text);
  }
});
