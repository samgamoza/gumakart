# Operations: GumaKart

20 December 2026, for the Philippines (Central Luzon pilot). Built from the offer, the CFO numbers, the marketing plan and the repo's own go-live notes. Prices found online are linked at the end; several come from comparison sites, not the supplier's own page, and are marked. Rules differ by place and change: confirm each permit with the authority or a professional. Not legal, tax or financial advice.

**The short version.** GumaKart is software run by one person today. Operations here means: keeping three sites up, setting up pilot shops by hand, answering sellers, and clearing the list of accounts and registrations that most features are waiting on. That list (section 6) is the real blocker, more than code.

## 1. What has to happen every day

Steps a seller or buyer sees are marked **(seen)**.

1. Check the three sites load and the ops health page shows no new errors.
2. Read new seller messages and reply the same day **(seen)**.
3. Set up any shop whose photos and prices arrived: load products, place a practice order with the seller **(seen)**.
4. Look at yesterday's orders across pilot shops: any stuck unpaid, or paid and not shipped? Message the seller **(seen)**.
5. Fix the top problem a seller named; deploy if needed.
6. Note the day's numbers: sellers talked to, shops live, orders through links.

Once the pieces are connected, GumaKart does these without you: order updates to buyers, payment-check hints for the seller, tracking updates, review requests.

## 2. Suppliers

| Need | Supplier | Published price | Notes |
| --- | --- | --- | --- |
| Hosting for the three sites and the engine | Cloudflare Workers Paid | US$5 a month per account, including 10 million requests | In use. Source: Cloudflare's pricing page |
| Database | Neon | Not confirmed here | In use. Check the plan and its restore window in the Neon console |
| SMS | Semaphore | About ₱0.50 a message before VAT (comparison sites, not Semaphore's own page) | Not connected on the live site. PhilSMS is listed at about ₱0.35 as an alternative |
| Email | Resend | Not confirmed here | Connected on the live admin site |
| Online payments | PayMongo | GCash 2.23%, QR Ph 1.34%, before 12% VAT on the fee; no monthly fee | On hold until business and BIR registration |
| Parcel tracking | 17TRACK | Sold as prepaid quota valid 12 months; no public per-number price found | The repo's notes say new accounts get 200 free numbers. Not connected |
| Rider booking | Lalamove, Grab, BayanGo | By quote, per delivery; the seller or buyer pays the fare | No keys on the live site. BayanGo's backend is not hosted yet |
| Parcel booking (J&T, LBC, Flash) | J&T business account, or a multi-courier aggregator | Quote only | Not built; needs an account and API documents first |
| AI (replies, screenshot checks) | The GPU bridge, with a cloud model as backup | Not confirmed here | Bridge keys are on the live admin site. No cloud AI key was found there |

**For the CFO to re-run.** Two inputs in `numbers.json` leave out VAT. Gateway fee: 2.23% plus VAT is about 2.50%, so ₱4.97 instead of ₱4.44. SMS: ₱0.50 plus VAT is ₱0.56, so ₱16.80 instead of ₱15.00 for 30 messages. Together that lowers what each paying seller leaves from ₱172.06 to about ₱169.73. `numbers.json` was not changed; the SMS and VAT figures should be confirmed on the suppliers' own pages first.

## 3. People

**Today: one person, unpaid.**

| Work | Slow first month (10 pilots) | At the goal (1,000 paying sellers) |
| --- | --- | --- |
| Shop setup | About 10 hours in total, at 1 hour a shop (assumption from `offer.md`) | About 1,000 hours across the year; needs a helper or a self-serve import |
| Seller support | Under 1 hour a day (estimate) | Unknown. No pilot data yet; measure messages per seller per week in the pilot |
| Visits and outreach | About 30 conversations in the month | A tested channel, not visits alone |
| Building and fixing | The rest of the week | The same |

**Wage reference.** The confirmed daily minimum for non-agriculture work in Pampanga is ₱600, from 16 April 2026. One report describes a rise to ₱645 around the end of December 2026; it was not confirmed, so check the regional wage board. At ₱600 for 26 days, a full-time helper costs about ₱15,600 a month before the employer's share of SSS, PhilHealth and Pag-IBIG and 13th-month pay. The CFO's what-if used ₱30,000. Ask an accountant for the full cost.

## 4. Routines

**A. Morning check (10 minutes)**
1. Open kart.guma.one, admin.guma.one/login and ops.guma.one/login.
2. Open ops → System health. Any new error: note it.
3. Read seller messages. Reply to each today.

**B. Setting up a pilot shop**
1. Get photos, prices and stock by Messenger. Ask for the pickup address and the GCash or Maya number.
2. Create the shop; load up to 20 products with the seller's own words.
3. Send the link to the seller. Ask them to place one practice order on their own phone.
4. Fix what confused them. Cancel the practice order.
5. Agree where they will share the link first. Check back in 2 days.

**C. "The buyer says they paid; the seller sees no money"**
1. The seller checks their own GCash or Maya app, not the screenshot.
2. If the money is there, the seller confirms the order.
3. If not, the seller asks the buyer for the reference number and waits. The order stays unpaid.
4. Never tell a buyer their payment is fake. Say it has not arrived yet.
5. GumaKart never holds or moves the money, and does not refund. Say so plainly.

**D. A complaint**
1. Reply the same day. Say sorry once.
2. Say what happened in plain words, what you will do, and by when.
3. Do it. Tell them when it is done.
4. Write it down: what broke, and what would stop it happening again.

**E. Putting a change live**
1. Run the tests. If there is a new database migration, apply it to the live database first; the deploy refuses otherwise.
2. Push. The deploy takes about 5 minutes and updates all three sites.
3. Check the three sites load, and the page you changed.
4. If something is wrong, redeploy the previous version.

**F. Weekly (30 minutes)**
1. Count the three numbers in `marketing.md`.
2. Check spend against the ₱7,500 budget and the services bills.
3. Once a quarter: the restore drill in `docs/RUNBOOK-BACKUPS.md`. It has never been recorded as done; do the first one before the pilot starts.

## 5. Tools

Already in place: GumaKart itself (shops, orders, seller console), Cloudflare, Neon, GitHub with a deploy that checks before it ships, Resend.

Still to choose: bookkeeping. Ask your accountant which tool they work with before picking one. Until then, a spreadsheet of money in and out is enough for a business with no revenue yet.

## 6. Accounts, registrations and permits

| Item | Why | Where to confirm | State |
| --- | --- | --- | --- |
| Business registration for Guma One Inc. | Needed to bill sellers and open gateway accounts | SEC, [sec.gov.ph](https://www.sec.gov.ph) | The go-live notes say "waiting on" |
| BIR registration and invoicing | Needed before charging ₱199 | BIR, [bir.gov.ph](https://www.bir.gov.ph) | Waiting |
| Mayor's or business permit, barangay clearance | Usual for any business address | Your city hall | Not recorded |
| Data privacy: privacy notice, a named data protection officer, registration if required | GumaKart stores buyers' names, numbers and addresses | National Privacy Commission, [privacy.gov.ph](https://privacy.gov.ph) | Privacy and terms pages exist on the site; registration not recorded |
| Internet Transactions Act (RA 11967) duties for online platforms | GumaKart hosts other people's shops | DTI, [dti.gov.ph](https://www.dti.gov.ph) | The README flags it; not done |
| Whether payment checking needs a BSP licence | GumaKart never holds money, but confirm | BSP, [bsp.gov.ph](https://www.bsp.gov.ph), with a lawyer | Review pending, per your earlier decision |
| Meta business verification and app review | Chat replies on Messenger, Instagram and WhatsApp | Meta Business settings | Pending |
| SMS sender name | So texts show "GUMAKART" | Semaphore | Not done |
| Employer registrations (SSS, PhilHealth, Pag-IBIG) | Only when you hire | Each agency | Not needed yet |
| Insurance | Optional; ask a broker about cyber and liability cover | A licensed broker | Not looked at |

## 7. Risks

| # | What goes wrong | How likely | How bad | The plan |
| --- | --- | --- | --- | --- |
| 1 | You are sick or away; nobody else can run it | Medium | High | Write routines A to E down (this file). Keep access details in a password manager someone you trust can open |
| 2 | Nobody pays for Pro | High, per the panel | High | Pilots before ads; test GumaPay on real statements; keep costs near zero until proof |
| 3 | A buyer pays, the money does not arrive, and the seller blames GumaKart | Medium | High | Routine C. The site now says the seller checks the money |
| 4 | A site or the database goes down | Low to medium | High | Morning check, ops health page, the backup runbook; do the first restore drill |
| 5 | A change breaks the live site | Medium | Medium | Routine E. The deploy's checks, and redeploying the last version |
| 6 | Meta rejects or delays app review | Medium | Medium | Sellers paste links by hand meanwhile; the shop link does not depend on Meta |
| 7 | A registration or licence turns out to be required and missing | Medium | High | Section 6, with a lawyer and an accountant, before charging anyone |
| 8 | A leak of buyers' personal data | Low | Very high | Keep secrets out of chats and files; reset the exposed test-database password; never copy the live database to a laptop |
| 9 | SMS or AI costs grow faster than revenue | Medium | Medium | Caps per shop already exist for AI checks; set an SMS cap and watch the weekly bill |
| 10 | A copycat with more reach (Meta, Page365, a payment gateway) | Medium | Medium | Win a small area first with real sellers; the payment check on the seller's own account is the part to protect |

## Open questions

- Which Neon and Resend plans are in use, and what do they cost?
- Semaphore's own price and credit rules.
- How many support messages does one seller send a week? (Measure in the pilot.)
- Does checking payments need any BSP registration?
- Which two couriers do pilot sellers use most?

## Sources

- [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [Philippines SMS pricing comparison, sent.dm](https://sent.dm/en/resources/sms-pricing/philippines-sms-pricing)
- [PayMongo pricing](https://paymongo.com/pricing) and [HitPay's fee comparison](https://hitpayapp.com/ph/payment-gateway-fees-philippines)
- [17TRACK on tracking API pricing models](https://www.17track.net/en/blog/tracking-api-pricing-models-explained-per-call-vs-per-shipment-how-to-estimate-your-real-cost)
- [Grant Thornton: minimum wage increase in Region III](https://www.grantthornton.com.ph/technical-alerts/outsourcing-alert/2025/minimum-wage-increase-in-region-iii-central-luzon/) and [SunStar: wage hike from 16 April](https://www.sunstar.com.ph/pampanga/another-p40-wage-hike-in-cl-starts-on-april-16)
- [People Matters: the unconfirmed ₱645 report](https://sea.peoplemattersglobal.com/news/economy-policy/central-luzon-minimum-wage-hike-to-benefit-920000-workers-from-december-30-53946)

Next: `/founder-launch`.
