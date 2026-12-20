# Unit economics: GumaKart Pro (all money in Philippine pesos; one unit is one paying seller for one month; the 'per day' fields hold per-month figures because days_per_month is 1)

## The CFO's note

Revised 20 December 2026 for the owner's new goal: at least 1,000 paying sellers by the end of 2027 (was 300). All money is in pesos. One unit is one seller paying ₱199 for one month. Not financial, tax or legal advice: have an accountant check the structure, taxes and any payroll before money moves.

**The margin.** Each paying seller leaves ₱172.06 a month after its own costs (86%). At 1,000 paying sellers the profit margin is 81%. On today's costs the plan breaks even at 62 paying sellers and year 1 makes ₱348,886 on ₱549,240 of revenue.

**That result uses costs that will not hold at 1,000 sellers.** ₱0 for people, ₱3,000 for services and ₱7,500 a month to find sellers are today's figures. With more realistic ones:

| Change | Break-even | Year 1 result | Cash needed first |
| --- | ---: | ---: | ---: |
| Today's costs | 62 sellers | ₱348,886 | ₱63,176 |
| Services at ₱10,000 a month | 102 | ₱264,886 | ₱112,176 |
| ₱25,000 a month to find sellers (₱300 each) | 163 | ₱138,886 | ₱187,867 |
| One helper at ₱30,000 a month | 236 | -₱11,114 | ₱287,867 |
| Two helpers at ₱30,000 each | 410 | -₱371,114 | ₱546,749 |
| All of: two helpers, ₱10,000 services, ₱25,000 for sales | 553 | -₱665,114 | ₱776,219 |

The loss in the last rows is a first-year effect: help is paid from month 1 while sellers only start paying in month 7. Once 1,000 sellers pay, the month itself is profitable in every row.

**The line to watch: the ramp.** The model assumes Pro opens in month 4, the first sellers start paying in month 7 after their 3 free months, and paying sellers then go 60, 150, 300, 500, 750, 1,000. That is the goal, not a forecast: in the 100-seller panel nobody would pay, and Pro's two features are not live.

| If | Year 1 result | Cash needed first |
| --- | ---: | ---: |
| 1,000 paying sellers by month 12 | ₱348,886 | ₱63,176 |
| Sellers start paying 3 months late (300 by month 12) | -₱38,249 | ₱94,676 |
| 300 paying sellers by month 12 | ₱25,413 | ₱68,515 |
| 100 paying sellers by month 12 | -₱76,103 | ₱85,213 |
| Sellers start paying 3 months early | ₱865,066 | ₱31,676 |

**Reaching sellers.** ₱7,500 a month is ₱90,000 a year, or ₱90 for each of 1,000 paying sellers. A seller who stays 12 months leaves about ₱2,065, so the plan could afford several times that. No channel has been tested, and the panel says sellers wait for another seller they know to vouch for it. The founding offer also covers only the first 100 sellers.

**Cash.** About ₱63,000 on today's costs. Plan for ₱290,000 if one helper is hired from the start, and more if sales spending rises.

**Three ways to improve the margin**
1. **Get sellers paying sooner.** Three months earlier turns ₱348,886 into ₱865,066. It depends on GumaPay's payment checks working with real statements.
2. **Price.** At ₱249 the year makes ₱486,886; at ₱149, ₱210,886. Both still work at this volume, so the ₱149 against ₱249 test can be decided by how many sellers sign up.
3. **Keep SMS low.** At 30 messages a seller-month the year makes ₱348,886; at 100, ₱252,286; with chat or email instead, ₱390,286.

**What this model leaves out**
- **Your own time**, and who supports 1,000 sellers and sets up their shops. The done-for-you setup alone is about 1,000 hours at the offer's assumed hour per seller.
- **Free sellers.** Reaching 1,000 paying could mean several thousand free shops; their running costs are assumed to fit inside the services line.
- **The 2.5% + ₱5 fee on Free.** Counted as ₱0, because online payment through PayMongo is on hold.
- **Cancellations, Advance at ₱399, taxes and registration costs.**

**The board's money conditions**
- *A fee model that matches how sellers get paid:* met on paper. A flat ₱199 covers its own costs with a wide margin.
- *What each of the first 100 sellers costs:* not met. It is unmeasured.
- *Share of orders paid online against COD and direct transfer:* still unknown; it needs pilot data.

Every number in the tables below is calculated from `numbers.json`. Where each input came from is in `cfo-sources.md`; several are estimates.

## One paying seller-month

| line | per paying seller-month |
| --- | ---: |
| Price | ₱199.00 |
| Collecting the P199 by GCash through a gateway (2.23%) | -₱4.44 |
| AI screenshot checks (estimate: 150 a month at P0.05) | -₱7.50 |
| SMS to buyers and the seller (estimate: 30 a month at P0.50) | -₱15.00 |
| **Contribution** (what each paying seller-month leaves to pay the fixed costs) | **₱172.06** (86%) |

## The margin that matters

Fixed costs: ₱10,500 a month (Services: Cloudflare, database, AI, email, domains (owner: under P3,000) ₱3,000, Finding sellers: ads, events, agent commissions (owner: P5,000 to P10,000) ₱7,500, People (owner: P0 for now; the owner's own time is not counted) ₱0).

- **Break-even: 62 paying sellers a month.** Below that you lose money every month.
- **Profit margin at your plan** (1,000 paying sellers): **81%** of every sale, after every cost.

## Year 1, month by month

| month | paying sellers a month | revenue | profit | cumulative (after ₱0 startup) |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 0 | ₱0 | -₱10,500 | -₱10,500 |
| 2 | 0 | ₱0 | -₱10,500 | -₱21,000 |
| 3 | 0 | ₱0 | -₱10,500 | -₱31,500 |
| 4 | 0 | ₱0 | -₱10,500 | -₱42,000 |
| 5 | 0 | ₱0 | -₱10,500 | -₱52,500 |
| 6 | 0 | ₱0 | -₱10,500 | -₱63,000 |
| 7 | 60 | ₱11,940 | -₱176 | -₱63,176 |
| 8 | 150 | ₱29,850 | ₱15,309 | -₱47,867 |
| 9 | 300 | ₱59,700 | ₱41,118 | -₱6,749 |
| 10 | 500 | ₱99,500 | ₱75,530 | ₱68,781 |
| 11 | 750 | ₱149,250 | ₱118,545 | ₱187,326 |
| 12 | 1,000 | ₱199,000 | ₱161,560 | ₱348,886 |

- **Year 1 operating profit: ₱348,886** on ₱549,240 of revenue.
- After the ₱0 startup spend: ₱348,886.
- Startup money earned back: month 10.
- Cash you need before it pays for itself: **₱63,176**.

## What if

| scenario | margin at plan | break-even sellers a month | year 1 profit |
| --- | ---: | ---: | ---: |
| Base plan | 81% | 62 | ₱348,886 |
| Price -10% | 79% | 70 | ₱293,962 |
| Volume -20% | 80% | 62 | ₱253,908 |
| Unit costs +15% | 79% | 63 | ₱337,732 |

The tool raised no flags, but see the CFO's note at the top: the result depends on a ramp that nothing yet supports, and on costs that will not stay this low at 1,000 sellers.
