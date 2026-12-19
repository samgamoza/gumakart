# Board brief: GumaKart

The board reviews this brief alone; it has no other context. Every fact here comes from the product's code and public pages. Anything not stated here is unknown, so treat it as an open question.

## The idea

**GumaKart** is a shop link and seller console for Filipino social sellers. It turns a chat on Facebook, Instagram, TikTok or WhatsApp into a paid, delivered order. It is built by Guma One Inc. as the entry point to a wider suite called Guma OS, and its stated north star is "make sellers famous".

## Who it is for

Small Filipino sellers who sell through social media posts and chat, mostly from a phone, often on mobile data. Pilot sellers are in Central Luzon (Pampanga area). Buyers are ordinary Filipino shoppers who reach the seller through a post or a chat.

## What the seller gets today (built and live)

- A storefront page at kart.guma.one/<shop>, with about 20 templates. The seller can change photos, colours and words, and reorder or hide the page's sections.
- A seller console at admin.guma.one: products, orders, checkout links pre-filled for a buyer, payment settings, reports, and point of sale.
- Sign-in with a phone or email code.
- Payments:
  - Cash on delivery.
  - GCash/Maya or bank transfer sent straight to the seller's own account, which the seller then confirms.
  - Online payment through PayMongo.
  - GumaKart never holds the seller's money.
- Delivery: courier booking, with automatic courier assignment. BayanGo (a related delivery service) is the planned default, with Lalamove and Grab as backups. Some courier keys are not set up yet.
- Parcel tracking.

## Being built now

- **GumaPay:** a background module that checks each payment against the order. It matches bank and e-wallet statements and per-order QR Ph codes made from the seller's own QR code, and tracks cash-on-delivery remittances. It verifies and reconciles payments; it is never the account the money lands in.
- **GumaChat:** an AI chat closer that answers buyers in Taglish, builds a customer record across channels, moves a six-stage deal pipeline, and sends checkout links. It was a separate product and is being folded into GumaKart.
- **GumaAds:** a related AI ad maker for the same sellers.

## Price

- Free to start, with no setup fee and no credit card.
- No per-order fee on orders the seller collects directly (cash on delivery, or GCash/Maya sent to the seller's own account).
- When a buyer pays online through GumaKart: a 2.5% + ₱5 platform fee on that order, plus the gateway's own fee (PayMongo/Xendit) at cost.
- Paid plans are drafted but not on sale: Pro ₱499/month ("AI Workspace for growing shops") and Advance ₱999/month ("Full AI commerce operating system"). Billing is off, and the public page says paid plans are being priced with pilot sellers.

## How sellers find it and how it is delivered

- Online only. Sellers sign up at admin.guma.one and share one shop link in their chats and posts.
- No acquisition channel, marketing spend or sales team is described.

## Constraints already decided

- GumaKart is the single entry point, backend and database for Guma OS.
- It never holds sellers' money.
- No fabricated reviews, counts or results. Sample screens are labelled "Sample".
- Prices stay hedged until tested with pilots.

## Unknown (do not invent)

- Number of sellers today, order volume and revenue.
- Budget, team size and runway.
- Cost of acquiring a seller, and retention.
- Market size.
- Named competitors.
