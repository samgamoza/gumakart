# Where the CFO numbers come from

Date: 20 December 2026. Each input in `numbers.json`, with its source. "Owner" means Sam answered it in this session. "Estimate" means a guess to replace with a real bill or measurement.

| Input | Value | Source |
| --- | ---: | --- |
| Price of Pro | ₱199 a month | Owner's working price, `pricing.md` (18 December 2026). Not yet charged to anyone |
| Gateway fee on the ₱199 | ₱4.44 (2.23%) | PayMongo's published GCash rate, as recorded in `competitors.md`. Assumes the plan is paid by GCash through a gateway; PayMongo is on hold today |
| AI screenshot checks | ₱7.50 | Estimate: 150 checks a seller-month at ₱0.05 each. No bill or measured figure behind it |
| SMS | ₱15.00 | Estimate: 30 messages a seller-month at ₱0.50 each. The rate and the count are both unchecked; confirm with Semaphore's price list and real usage |
| Services | ₱3,000 a month | Owner: "under ₱3,000". The top of that range is used |
| Finding sellers | ₱7,500 a month | Owner: ₱5,000 to ₱10,000. The middle is used |
| People | ₱0 | Owner: "₱0 for now" |
| Startup spend | ₱0 | None named. Registration, legal and BSP review costs are not included |
| Goal | 1,000 paying sellers by month 12 (end of 2027) | Owner, revised 20 December 2026 from 300 |
| Ramp | 0 for 6 months, then 60, 150, 300, 500, 750, 1,000 | Estimate. Assumes Pro opens in month 4, founding sellers get 3 free months, and the goal is met. See the check below |

## Checking the ramp against the panel

- In the 100-seller simulated panel, 21 would sign up for Free and none would pay (`panel/results.md`). In the 20-seller re-test of the new offer, 1 would sign up (`offer.md`).
- So the ramp is the owner's goal, not a forecast. The panel gives no paying rate to project from.
- As a rough guide only: if 1 in 5 free sellers later paid (an assumption), 1,000 paying sellers would need 5,000 free ones. At the panel's 21%, which is a ceiling, that means reaching about 24,000 sellers.

## How the tool was used

- The tool counts "units a day". Here `days_per_month` is 1, so those fields hold paying sellers a month.
- The tool prints "$"; the report was changed to "₱" afterwards. No figure was edited.
- The extra what-ifs in the CFO's note (late or early start, 100 or 300 sellers, SMS volume, helpers, higher service and sales costs) were run through the same tool with one input changed each time.
