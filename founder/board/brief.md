# Board brief: GumaKart (second sitting, 20 December 2026)

The board reviews this brief alone; it has no other context. Facts come from the product's code, its live sites, and the founder's own planning files. Anything not stated here is unknown, so treat it as an open question. All money is in Philippine pesos (₱).

A first board sat on 18 December 2026. Its result is in section 9 so you can see what changed; judge the business as it stands today, not the earlier memo.

## 1. The idea

**GumaKart** is a shop link and seller console for Filipino social sellers. It aims to turn a chat on Facebook, Instagram, TikTok or Messenger into a paid, delivered order. It is built by Guma One Inc., a new Philippine company, as the entry point to a wider suite called Guma OS. Its stated north star is "make sellers famous".

## 2. Who it is for

Small Filipino sellers who sell through social posts, chats and live sessions, mostly from a phone on mobile data. They are paid by GCash, Maya, bank transfer or cash on delivery (COD). The founder's planning files describe their day as: answering "magkano po?" (how much?) repeatedly, checking GCash payment screenshots by eye, and booking couriers by hand. Fake payment screenshots are described as their most reported loss. The first sellers will be in Central Luzon (Pampanga area).

## 3. What works today, and what does not

Live and working:
- A storefront page at kart.guma.one/<shop>, with about 20 templates.
- A seller console at admin.guma.one: products, orders, checkout links pre-filled for one buyer, reports, point of sale.
- Sign-in by phone or email code.
- COD, and GCash/Maya or bank transfer sent straight to the seller's own account. The seller checks their own wallet and confirms the order by hand. GumaKart never holds the money.
- Orders and customers can be exported as a file.

Built, but not working for real sellers yet:
- **Payment checks (GumaPay).** The seller uploads a statement file and the system matches payments to orders; the seller still confirms. It is not real time. It has not been tested on a real GCash or Maya statement. Whether a personal GCash account can export a usable file is unverified.
- **Screenshot check.** Compares a payment screenshot with the order and flags reused references, wrong amounts and wrong recipients. It cannot prove a screenshot is real. It needs an AI key that is not set on the live site.
- **Courier booking.** Lalamove, Grab and BayanGo (a related delivery service) booking is built. No courier account or key is live. J&T booking is not built; a waybill number can be typed in.
- **GumaChat**, an AI chat closer that answers buyers in Taglish and sends checkout links. Deployed but switched off. It needs Meta's app review and Meta keys, which are not in place.
- **Online payment through PayMongo.** On hold until business registration is complete.

Not built: importing products from Facebook, capturing "mine" comments in live sessions.

## 4. Price

- **Free, ₱0.** Shop link, products, order list, COD and direct GCash/Maya, with no GumaKart fee per order. The founder plans a written promise that Free stays free.
- **Pro, ₱199 a month. Planned, not on sale.** Automatic payment checks and courier booking from the order, and no GumaKart platform fee on online payments.
- **Advance, ₱399 a month. Planned, not on sale.** Pro plus helper accounts and higher volume.
- On Free, an order paid online through GumaKart would carry 2.5% + ₱5 plus the gateway's fee.
- Billing is switched off. The company cannot legally bill yet (business and tax registration pending). Nobody has been charged.
- Earlier drafts priced Pro at ₱499 and Advance at ₱999; those were dropped after a simulated price test put the acceptable range at ₱56 to ₱399.

## 5. The starting offer

"Done-for-You Shop Link": the seller sends photos and prices, and a person on the team loads the first 20 products. The seller places a practice order, then shares the link. No per-order fee on COD or direct GCash/Maya. If the seller leaves within 30 days, the shop is closed and they get their orders and customer list as a file. The offer states plainly that the seller still checks GCash and books the courier themselves. The first 100 sellers are offered Pro free for 3 months when it opens, then ₱199 locked for 12 months.

## 6. Evidence so far

There are no real sellers, orders or revenue yet. All demand evidence is simulated.

- **Simulated panel of 100 sellers** (AI personas, not people): 21 would sign up, all for the Free plan. None would pay. The most repeated reasons to pass: they would still check every GCash payment and book every courier by hand; no seller they know uses it; fear of "free now, charge later".
- **Offer re-test on 20 of the same simulated sellers:** 4 said yes to the old pitch, 1 said yes to the "Done-for-You" offer. 16 of 20 cited manual payment checks or courier booking.
- **Competitor research (public sources):**
  - Direct tools: Page365 (free plan; paid from ₱690 a month; chat auto-reply and live-selling order capture), Take App (free up to 50 orders a month; $29 a month; GCash QR with receipt upload, Lalamove booking), Prosperna, Shopify Philippines (₱1,550 a month).
  - Payment links: PayMongo (GCash 2.23%; Storefront ₱349 a month), HitPay, Maya, Xendit.
  - Also: Meta's own Business AI auto-replies for Pages (launched in the Philippines, price not stated), ManyChat, TikTok Shop, Shopee, Lazada.
  - The substitute most sellers use: Messenger plus a GCash QR plus a courier app, at ₱0.
  - The research found no tool that checks money sent straight to the seller's own GCash and joins it to the chat and the courier at a low price.
- **Money model (projection from the founder's inputs, not results):** at ₱199, each paying seller leaves ₱172 a month after its own costs. Break-even is 62 paying sellers on today's fixed costs (₱3,000 a month for services, ₱7,500 a month to find sellers, ₱0 for people). The goal is 1,000 paying sellers by the end of 2027, with the first paying sellers in month 7. Year 1 operating profit would be about ₱349,000 on that path; starting three months late makes it a ₱38,000 loss; hiring one helper at ₱30,000 a month makes it an ₱11,000 loss. Cash needed before it pays for itself: about ₱63,000.

## 7. The plan from here

- **Pilot starts Monday 11 January 2027:** ten sellers in Central Luzon, found by the founder in person and through seller group chats, each set up by hand on the Free plan.
- **Success lines set in advance:** at least 10 of about 30 sellers approached agree; at least 5 of 10 shops get a real order through the link within 14 days; at least 5 of 10 still share the link on day 30; at least 3 of 10 reserve Pro at ₱199 in writing (no deposit, because the company cannot take payment yet).
- **Pro opens only when all of these are true:** the pilot lines above are met; GumaPay reads a real GCash or Maya export, or one courier books from an order, for those pilots; the company can legally bill; one pilot agrees in writing to show real numbers. April 2027 is the earliest.
- **Reaching sellers after the pilot:** word of mouth in seller group chats, the shop link itself (each shop page carries the GumaKart name), and in-person visits. No ads until the gate is met. Cost of acquiring a seller is not yet measured.
- **Waiting on things outside the founder's control:** business and tax registration, Meta app review, a courier account, and a real statement file from a seller.

## 8. Constraints

- One founder, no staff. Runway is not stated.
- GumaKart is the single backend and database for Guma OS. Related products exist or are planned (GumaChat, GumaPay, GumaFlex, BayanGo delivery).
- It never holds sellers' money.
- No fabricated reviews, counts or results.

## 9. What the first board said (18 December 2026)

Vote: 3 FUND IF, 0 pass. Average 4.3 of 10 (Offers 4, Monopoly 4, Product 5). At that time the price was a 2.5% + ₱5 online-payment fee with Pro drafted at ₱499, and there was no offer, money model, panel or pilot plan. Its conditions were:

1. Name one thing, "chat to paid, delivered order", and pause everything else.
2. The loop works end to end with at least one courier live.
3. Pilot evidence: orders closed, time to first paid order, share needing no manual fix.
4. One proven 10x claim, before and after.
5. A fee model that matches how sellers get paid.
6. One named, guaranteed offer.
7. One acquisition channel, with its cost measured.
8. Win the pilot market before expanding.
9. A durability plan.
10. The AI chat closer ships draft-first, with the seller approving each reply.

## Unknown (do not invent)

- Market size and how many such sellers exist in Central Luzon.
- Cost of acquiring a seller, and retention.
- Whether real sellers behave like the simulated panel.
- Runway and the founder's other income.
- Whether GCash or Maya give sellers a statement file the system can read.
