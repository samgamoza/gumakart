# Offer: GumaKart "Done-for-You Shop Link"

Date: 20 December 2026. **Status: draft, not ready to launch. It scored worse than the old pitch in the re-test (section 6).** Nothing here has been published or promised to a seller. Panel quotes are simulated sellers: research, never testimonials.

## 1. What can be promised today

Checked in the code, the docs and the deploy logs. Live keys and per-shop settings were not checked.

| What sellers ask for | Today | Can we promise it? |
| --- | --- | --- |
| COD and direct GCash/Maya with no GumaKart fee per order | Works | Yes, once the owner agrees to put it in writing |
| Shop link and order list | Works | Yes |
| Orders and customers as a file | Built (CSV, up to one year per file) | Yes |
| Automatic check that GCash arrived | Deployed, but the seller uploads a CSV statement and still confirms. Not real time. What GCash exports to sellers is unverified; personal GCash may only email a PDF, which is refused | **No** |
| Catching a fake screenshot | Built, needs the AI key. Flags reused references, wrong amounts and wrong recipients. Cannot prove a fake | **No** |
| Lalamove, Grab or BayanGo booking | Built, waiting on live keys | **No** |
| J&T booking | Not built (a waybill can be typed in) | **No** |
| Products imported from Facebook, or new products by CSV | Not built | Only as work our team does by hand |
| "Mine" capture in lives | Not built | **No** |
| Online payment through PayMongo | On hold pending business registration, per the docs | Left out of the new pitch |

## 2. Problems between the seller and "paid, delivered order"

**Before signing up**
1. I have never heard of Guma One.
2. Nobody in my seller groups uses it.
3. Free now, but they will charge later.
4. A percentage fee, like Shopee again.
5. I have no time to type in all my products.
6. Is my money safe with them?
7. I tried a store link before and dropped it.
8. It doesn't bring me buyers.

**While using it**

9. My buyers want to chat, not open a link.
10. My buyers will think the link is a scam.
11. I still check every GCash payment myself.
12. Fake GCash screenshots.
13. I still book Lalamove or J&T myself.
14. My items change every live.
15. One more app to keep updated, on prepaid data.
16. My helpers have to learn it.

**After**

17. COD parcels come back.
18. If I stop, I lose my orders and customer list.
19. If something breaks, who do I talk to?

## 3. Solutions, scored

Value to the seller and cost to us, 1 to 5. These are judgements: there is no `numbers.json` yet.

| Solution | Solves | Value | Cost | Keep? |
| --- | --- | ---: | ---: | --- |
| Our team loads the first 20 products | 5, 7 | 4 | 3 | Yes |
| Written promise: no per-order fee on COD or direct GCash/Maya, and Free stays free | 3, 4, 6 | 4 | 2 | Yes |
| Pro price shown up front (₱199) | 3 | 3 | 1 | Yes |
| Practice order before sharing the link | 7, 10, 16 | 3 | 1 | Yes |
| Keep selling in chat next to it | 9 | 3 | 1 | Yes |
| Close the shop and send the files on request | 3, 18 | 3 | 1 | Yes |
| Automatic payment check | 11, 12 | 5 | 4 | **When it works** |
| Courier booking from the order | 13 | 5 | 3 | **When keys are live** |
| A nearby seller showing real orders | 1, 2, 7, 10 | 5 | 2 | **Needs real pilots** |
| Cash guarantee | 1 | 2 | 4 | No: the plan is free, so there is nothing to refund |

## 4. The stack

- **Core:** a ready shop link that answers "magkano po?" and takes the order.
- **Bonus 1, setup done for you:** the first 20 products, loaded by a person.
- **Bonus 2, founding price:** Pro free for its first 3 months when it opens, then ₱199 locked for 12 months, for the first 100 sellers.
- **Guarantee:** the written no-fee promise, plus an easy exit. After 30 days we close the shop on request and send the orders and customer list.
- **Scarcity:** only the 100-seller limit, and only if it is really enforced. No countdown.

**Cost (assumptions, not data).** If loading 20 products takes 60 minutes at ₱100 an hour, that is ₱100 a seller, or ₱10,000 and 100 hours for 100 sellers. Product updates are not included. Replace these with real numbers in `/founder-cfo`.

**Needs the owner's yes before anyone sees it:** the "stays free" promise (hard to take back), the staff time for setup and closing shops, and the founding price.

## 5. Value equation (our judgement, 1 to 10)

For time and effort, higher is better (faster, easier).

| | Old pitch | New offer | Why |
| --- | ---: | ---: | --- |
| Dream outcome | 4 | 4 | Still a shop link. Checking payments and booking couriers stay with the seller |
| Likelihood | 2 | 3 | Clear promises, but no proof from a seller they know |
| Speed | 4 | 6 | Setup is done for them |
| Effort | 3 | 5 | No typing, but the daily work is the same |

The offer improved setup. The panel cares more about the daily work and the proof, which did not move.

## 6. Re-test: 20 simulated sellers

**Old pitch: 4 of 20 would sign up. New offer: 1 of 20.**

- **Who:** the same 20 people from the 100-seller panel, drawn at random but keeping its mix (4 who said yes, 16 who said no). The skill's `--quick` deals different people, so it was not used as is.
- **What changed:** three of the four yeses became no (P034, P036, P070). P066 stayed yes. No "no" became a yes.
- **How sure:** not very. The sample is small, each seller answered each pitch once, and the old pitch was not re-run. A drop of 3 could be chance. What the test does show is no sign of improvement.
- **The pitch may have hurt itself:** it says more plainly than the old one that the seller still checks GCash and books the courier. That is true, so it should not be hidden.

**What eased**
- Setup effort: nobody passed because of typing in products. P098 said this "saves me the encoding" and still passed.
- Fees and "free now, charge later": nobody passed on price.

**What is left**
- **16 of 20** said they would still be checking payments or booking couriers by hand.
- **14 of 20** would be moved by payment checks or courier booking that already work.
- **14 of 20** would be moved by another seller like them using it.

> "The parts that eat my day are checking GCash screenshots and booking Lalamove or J&T, and I would still do both by hand." (P041)

> "A seller I know from my Facebook groups showing me real orders that came through her link." (P025, on what would change their mind)

Don't use this run's price answers: the new pitch shows ₱199, which pulls the answers towards it. Full results: `panel-offer/results.md`.

## 7. What this means

Packaging is not the problem. The missing pieces are the product and the proof, so better wording won't fix it.

1. **Test payment checking with real files.** Get a real GCash, GCash for Business and Maya export from one or two sellers and see what GumaPay can read. This decides whether the main promise is possible as built.
2. **Set up 5 to 10 pilot sellers by hand** with the done-for-you setup. Aim first at sellers buried in "magkano po?" chats: 75% said yes in the first panel (6 of 8, a thin group), and none were in this sample. Measure orders through the link, chats saved, and where buyers drop off.
3. **Get one courier live**, so booking from the order works.
4. **Then rewrite the offer** around "we check the payment and book the rider", with real pilot results shown with permission, and re-test on these same 20 sellers.

Don't spend on ads before steps 1 and 2.

Next: `/founder-cfo` (needs the cost numbers).
