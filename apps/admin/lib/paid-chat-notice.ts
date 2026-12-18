/**
 * Phase 36e part 2: the "Paid ✅" message sent in the Messenger/Instagram chat an order came from,
 * once its payment is confirmed (PayMongo, or the seller's Confirm payment). Pure, so it can be tested.
 * It never mentions a reversal or a partial payment.
 */
export function paidChatNotice(input: { orderNumber: string; deliveryType: string | null; buyerName?: string | null }): string {
  const name = (input.buyerName ?? "").trim().split(/\s+/)[0]?.slice(0, 40);
  const hi = name ? `Paid ✅, salamat po ${name}!` : "Paid ✅, salamat po!";
  const next =
    input.deliveryType === "pickup"
      ? "Ihahanda na po namin, sasabihan ka namin pag ready na for pickup."
      : "Packing na po, sasabihan ka namin pag naipadala na.";
  return `${hi} Natanggap na namin ang bayad para sa order ${input.orderNumber}. ${next}`;
}
