# Pricing: GumaKart

Inputs: the 100-seller simulated panel (`founder/panel/`, curve in `founder/pricing-curve.md`), competitor prices in `founder/competitors.md`, and the plan drafts in `packages/plans/src/catalog.ts`. All amounts are pesos per month unless marked; the curve file prints "$" because the tool's label is fixed, but every answer was given in pesos.

**Margin check: done on 20 December 2026** (`founder/cfo.md`). At ₱199 each paying seller leaves ₱172.06 a month before fixed costs, and the plan breaks even at 62 paying sellers on today's costs. Giving up the platform fee on paid plans costs nothing today, because online payment through PayMongo is on hold.

## 1. What the panel said (simulated, so it picks what to test, not the answer)

80 of 100 answers were usable; 20 were dropped by the tool as out of order (mostly a "too cheap" of ₱0).

| point | ₱/month | meaning |
| --- | ---: | --- |
| PMC | 56 | below this it looks too cheap to be good |
| OPP | 102 | least resistance either way |
| IPP | 201 | as many call it a bargain as expensive |
| PME | 399 | above this too many will not buy |

Acceptable range **₱56 to ₱399**. Medians: too cheap 49, bargain 149, getting expensive 399, too expensive 699.

The bigger finding: **21 of 100 would sign up, all for the free plan, and none would pay yet.** Most also refuse the online-payment fee. The price curve says what a paid plan could cost *once it does something they want*; it does not say they want the current one.

## 2. What competitors charge

- Cheapest paid store tools: PayMongo Storefront ₱349, Page365 ₱690, Shopify ₱1,550 (median ₱690). Dollar tools $17 to $50.
- Free tiers: Page365, Take App (50 orders/month), HitPay, ManyChat.
- Online GCash payment: a plain PayMongo, HitPay or Xendit link costs about 2.2 to 2.5%. GumaKart today costs about 4.7% + ₱5 (2.5% + ₱5 on top of the gateway).

## 3. The recommendation

**This changes the drafted plans.** The catalog drafts Pro (id `growth`) at ₱499 and Advance (id `pro`) at ₱999. Both sit above the panel's ₱399 ceiling and Advance is above every comparable tool's entry price. The recommendation is to lower both before billing is switched on. Nothing in code is changed by this document.

| Plan | Price | What it gives | Why step up |
| --- | ---: | --- | --- |
| **Free** | ₱0 | Shop link, products, order list, COD and direct GCash/Maya to the seller's own account, no per-order fee | Stays free for good, in writing |
| **Pro** | **₱199** | Everything in Free, plus automatic payment checks on direct GCash/Maya (GumaPay matching) and courier booking from the order | Stops fake screenshots and hand-matching, the most repeated "what would flip me" answer |
| **Advance** | **₱399** | Everything in Pro, plus helper accounts and higher volume, for shops with 150+ orders a month | More hands and more orders without more chaos |

Why ₱199: it sits on the IPP (₱201), well inside the range, and under the cheapest local paid tool (₱349), so the comparison a seller makes in a group chat is favourable. ₱399 for Advance is the top of the range, so it only works for the high-volume segment, and only if the helper and volume features exist.

**Pro is worth charging for only when its features exist.** GumaPay's payment matching and courier booking are not live today. Until they ship, keep billing off, as it is now, and sell only Free.

**The online-payment fee. Decided 18 December 2026: 0% platform fee on paid plans.** Free keeps 2.5% + ₱5 per online-paid order; Pro and Advance pay no GumaKart platform fee on online payments, only the gateway's own fee at cost. Paying the monthly plan is the way to escape the per-order cut. (The other option, about 1% + ₱5 for everyone, was not chosen.) Still to confirm with `/founder-cfo` that the lost fee revenue is covered.

## 4. Opening offer (no fake anchors)

**Founding seller, Central Luzon pilots:** Pro free for the first 3 months, then ₱199 a month locked for 12 months. Open to the first 100 sellers or until 31 March 2027, whichever comes first. After that Pro is ₱199 at the normal terms. No "was ₱499" line: ₱499 was never charged.

Pair it with a written promise on the pricing page: COD and direct GCash/Maya stay free, with no per-order fee, on every plan. "Free now, charge later" was a top reason to pass.

## 5. What to test with real sellers

1. **₱149 vs ₱249 for Pro.** Two versions of the pricing page, or a pre-sale/waitlist at each price, sent to two halves of the pilot seller list. Count sellers who reserve with a ₱0 deposit and name a start date, then the share who actually pay when billing opens.
2. **Does 0% on paid plans move sellers up?** Show pilot sellers who take online payments what last month's orders would have cost on Free (2.5% + ₱5) against Pro (₱199 and 0%), in pesos, and count how many choose Pro.
3. **Does anyone pay before GumaPay matching ships?** A ₱199 Pro with only courier booking, offered to 20 pilots. If almost nobody takes it, matching is the product and the price waits for it.

## 6. The panel's price objections, in their words (simulated sellers, research only)

1. "Free now, but they will charge later, and by then I will have moved my buyers to their link." (P006)
2. "The only option that actually protects me from fake GCash screenshots is the online payment, and 2.5% + ₱5 on top of 2.2% is almost 5% gone from orders where I only make maybe ₱80-150." (P002)
3. "I'd still be matching payments by hand, and the only part that does it for me charges a percentage, which is exactly what I left Shopee and Lazada to get away from." (P009)

Next: `/founder-cfo` once the cost numbers exist, then `/founder-offer`.
