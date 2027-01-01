# Seller console navigation merge — December 2026

Scope: `apps/admin` navigation only. No page was deleted or moved, no address changed, no API changed.

## What changed

The sidebar went from about 33 entries to 15: one entry per job. Pages that used to be their own entries are now tabs of the entry they belong to.

| Entry | Tabs (each is an existing page) |
|---|---|
| Home, Orders, Checkout links, Reports, POS, Help | none |
| Products | Products · Stock · Categories |
| Chats | Messenger & Instagram · Online store chat · WhatsApp |
| Customers | Customers · Reviews · Suki loyalty |
| Deliveries | Deliveries (`/orders?tab=shipping`) · Parcels & tracking |
| Online store | Store look · SEO · Checkout & taxes |
| Marketing | Create · Campaign kit · Auto-posting · Send to customers (SMS campaigns, Payday & restock) · Offers (Discounts, Gift cards) |
| Modules & apps | GUMA modules · Apps · Sales channels · Tracking pixels · API & webhooks |
| GUMA Workspace | Overview · Approvals |

Settings went from 14 sections to 9: Business (+ Branches), Payments, Delivery (+ Shipping rates), Team (Staff & roles, Partner access, Activity), POS, Notifications (+ Texts to buyers), Plan, Password & security, Help & support. Wallet and KYC stay hidden, as before.

## How it works

- `lib/dashboard-nav.ts` holds the menu. An entry can list `tabs`; a tab can list `pages` (shown as a second row). `locate(pathname, tabParam)` returns the one entry, tab and page for an address. The longest matching address wins, and an address that names `?tab=` beats one that doesn't.
- `lib/settings-nav.ts` holds the settings sections, with the same `tabs`.
- `components/admin-shell.tsx` draws the tab row above the page title for every page, marks one sidebar entry as current, and searches all pages (tabs and settings included) from "Find a page".
- Permissions are unchanged: every address keeps its own `canOpenPage` rule. An entry shows when the role can open it or any of its tabs, and links to the first one it can open. Tabs the role can't open are not drawn.
- Plan locks are unchanged: a locked tab shows the plan badge and opens the same upgrade prompt as a locked entry.
- `components/workspace-shell.tsx` no longer draws its own module row. It still does the plan check for the pages that render through it.
- `components/orders-manager.tsx` now updates the address with `replaceState(null, …)` so the router announces filter changes and the menu can follow them (Deliveries ↔ Orders).

To add a page to the menu: add it as an entry or a tab in `lib/dashboard-nav.ts` (or `lib/settings-nav.ts`), and add its address to `ADDRESSES` in `e2e/pages.mjs`.

## GUMA modules page

`/modules` lists the six modules guma.one says plug into GumaKart: GumaChat, GumaPay, BayanGo, PrintAir, GumaFlex and GumaPulse. `app/api/modules/route.ts` works out each one's state for the shop from what is really set up:

| State | Meaning | Decided by |
|---|---|---|
| On | Working for this shop now | A connected Page (GumaChat); a way to get paid (GumaPay); BayanGo keys set (BayanGo); the PrintAir handoff secret (PrintAir); the AI check (GumaFlex); products exist (GumaPulse) |
| Ready to set up | One setup step away | The action on the row goes to that step |
| Coming soon | Built, not switched on for this deployment | The provider check is not configured |
| On its own site | Works today, not connected to this GumaKart | PrintAir without the handoff secret |

The page has no switches: a module is on because the thing underneath it is set up. "Early version" marks the modules guma.one lists as MVP (GumaChat, GumaPay, GumaPulse). Keep the stages in step with guma.one's register (`gumaone: src/lib/company.js`).

Pages that belong to a module show its name beside the page title (Chats: GumaChat, Deliveries: BayanGo, Payments: GumaPay, Stock: GumaPulse, the Marketing create tabs: GumaFlex). Set it with `module` on an entry, tab or settings section.

## Tests

Both live in `e2e/` (plain Node + Playwright, same style as `smoke.mjs`):

- `npm run first-link` — a new seller signs up, confirms the email code, adds a product, sets how buyers pay and gets a checkout link. Needs dev-mode email. Creates one test shop per run.
- `npm run pages` — signs in as an owner and opens every sidebar link, every tab and every address in `ADDRESSES`. A page passes when it loads, keeps the seller signed in, shows a heading, doesn't crash, and the menu marks exactly one current entry (and one current tab). `PAGES_ONLY=/settings` checks one area.

Before the merge, 10 of 57 addresses failed the "one current entry" check (two entries lit, or none). After it, all 57 pass.

## Not done here

- The `pages` test runs as the shop owner only. The role filtering for tabs is in place but has no automated test with a staff or cashier login yet.
- The Marketing Studio keeps its own Photos / Video / Copywriter / Posts switcher under the Create tab.
