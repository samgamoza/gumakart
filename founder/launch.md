# Launch plan: GumaKart

20 December 2026. Built from the marketing plan, the operations section, the CFO numbers and the offer re-test. The panel is simulated sellers; this plan exists to replace it with real ones. Not legal or financial advice.

**Two launches, not one.**
- **The pilot start: Monday 11 January 2027.** Ten sellers, set up by hand, on the free shop link. This is the real-world test.
- **Opening Pro at ₱199: no date yet.** It opens when the gate in section 5 is met. The CFO model assumed month 4 (April 2027); treat that as the earliest, not a promise.

One mismatch to settle: `pricing.md` ends the founding-seller offer on 31 March 2027, but Pro is not expected to open before April. Move the end date or drop it.

## 1. The test before any spending

**The test.** A subscription is normally tested with a founding-member offer paid up front. GumaKart cannot take payment yet (business and BIR registration are pending and billing is off), so the test is the nearest honest thing: ten pilot sellers on the free link, then a written reservation for Pro at ₱199 with no deposit.

**Success lines, written before it runs**

| Question | Success | What the panel said |
| --- | --- | --- |
| Will sellers try it? | At least 10 of about 30 sellers you talk to agree to a setup | 21 of 100 would sign up (a ceiling) |
| Do their buyers use the link? | At least 5 of 10 shops get a real order through the link within 14 days | Sellers feared buyers would ignore it |
| Do they keep using it? | At least 5 of 10 still share the link on day 30 | Not measured |
| Would they pay? | At least 3 of 10 reserve Pro at ₱199 in writing, naming what they would pay for | 0 of 100 would pay |

If real sellers fall well short, trust them over the panel: go back to `/founder-offer` or `/founder-pricing`. If nobody reserves Pro, payment checking and courier booking are the product, and the price waits for them.

## 2. The countdown

Owner is Sam unless stated. **Bold** tasks are the critical path: if they slip, the date they feed slips.

**Week of 21 December**

| Task | By | Feeds |
| --- | --- | --- |
| **Ask one or two sellers for a real GCash or Maya statement export, with buyers' details removed** | Sat 26 Dec | Pro |
| **Call an accountant: what Guma One Inc. needs before it can bill ₱199 (SEC, BIR, permits), and how long each takes** | Wed 23 Dec | Pro |
| Run the first database restore drill and record it (`docs/RUNBOOK-BACKUPS.md`) | Sat 26 Dec | Pilot |
| Reset the exposed test-database password | Tue 22 Dec | Safety |
| Open a 17TRACK account and add its key; then ask Claude to test one real J&T waybill | Sat 26 Dec | Pilot, nice to have |
| Trademark, domain and handle checks from `brand.md` | Sat 26 Dec | Brand |

**Week of 28 December** (marketing calendar, L-14 to L-8)

| Task | By |
| --- | --- |
| **List 30 full-time chat sellers you can reach in Pampanga** | Mon 28 Dec |
| Walk your own demo shop on a phone, with a practice order. Note anything confusing | Tue 29 Dec |
| Write the one-message pitch and the setup steps (routine B in `ops.md`) | Wed 30 Dec |
| Look at a shop link's preview in Messenger; fix it if it shows GumaKart before the seller | Wed 30 Dec |
| **Message the first 10 sellers, one by one** | Sat 2 Jan |

**Week of 4 January** (L-7 to L-1)

| Task | By |
| --- | --- |
| Message the next 10 sellers | Mon 4 Jan |
| **Visit or call those who replied; collect photos, prices, pickup address** | Thu 7 Jan |
| **Soft open: build the first 2 shops with the friendliest sellers; each places a practice order** | Thu 7 Jan |
| Build shops 3 to 5 | Fri 8 Jan |
| Fix whatever the soft open showed. No other changes go live after Saturday | Sat 9 Jan |
| Ask a lawyer: data privacy registration, Internet Transactions Act duties, and whether payment checking needs anything from the BSP | Fri 8 Jan |

**In parallel, no fixed date (they gate Pro, not the pilot)**
- **Business and BIR registration**, on the accountant's timeline.
- **Meta business verification and app review**, then the Meta keys on the live site.
- **One courier live**: apply for Lalamove API access, or host BayanGo's backend.
- **GumaPay against the real statement files**, once they arrive (Claude, when asked).

## 3. Launch day: Monday 11 January 2027

| Time | What | If it breaks |
| --- | --- | --- |
| 8:00 | Morning check: the three sites and the ops health page | Site down: redeploy the last version; tell the five sellers to hold |
| 8:30 | Open each of the five shops on a phone; place and cancel one practice order each | A shop is wrong: fix it before that seller shares |
| 9:30 | Message each seller: "Ready na po. Share n'yo na ang link sa suki n'yo." Help write their own post (hook 7) | A seller got cold feet: don't push; ask what worries them and write it down |
| 10:00 to 12:00 | Stay reachable. Watch orders come in | A buyer is confused: ask the seller for a screenshot of where they stopped |
| 13:00 | Call or message each seller: any buyer questions? | |
| 15:00 | Fix the top problem if it is small. Otherwise note it for Wednesday | Don't deploy anything large today |
| 18:00 | Evening, when buyers are online: check orders again; answer sellers | A "paid but no money" case: routine C in `ops.md` |
| 20:00 | Write down the day: shops live, links shared, orders, problems | |

There is no public announcement and no opening offer today. Tell pilots about the founding price in person only once it is approved.

## 4. The first 30 days

**Each week, count**

| Number | Change something if |
| --- | --- |
| Sellers who agreed to a setup, out of those you talked to | Under 1 in 5 after 15 conversations |
| Shops with a real order through the link | Under half by day 14 |
| Orders through the link per shop, against their chat orders | Flat or falling in week 2 |
| Seller messages to you per shop per week | Rising week on week: the product is confusing, or you need help sooner than planned |
| Spend against ₱7,500 | Over by day 20 |

Paying sellers against break-even (62) is not tracked yet: nobody can pay in the pilot. Reservations stand in for it.

**Reviews**

- **Day 7, Mon 18 Jan.** How many shops are live? Where did buyers stop? What one thing do sellers ask for most?
- **Day 14, Mon 25 Jan.** Did half the shops get a real order? Go on, change, or stop? Ask each pilot for two names.
- **Day 30, Wed 10 Feb.** How many still share the link? Offer the Pro reservation. How many took it, and what did they say they would pay for? Has anyone agreed in writing to have their real numbers shown?

## 5. The gate for opening Pro, ads and agents

All of these, not some:

1. At least 5 of 10 pilots still use the link after 30 days.
2. At least 3 reserved Pro at ₱199.
3. GumaPay reads a real GCash or Maya export, or one courier books from an order, for those pilots.
4. Guma One Inc. can legally bill, and the lawyer's questions are answered.
5. One pilot has agreed in writing to show real numbers.

Then set Pro's date, re-run `/founder-consumer` with the real proof in the pitch, and re-run `/founder-plan`.

Next: `/founder-plan` compiles everything.
