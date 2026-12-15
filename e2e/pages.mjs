/**
 * Pages: every page a seller can reach opens, and every older address still works.
 *
 * Signs in as a shop owner, then visits
 *   - every link in the sidebar (folded groups are opened first),
 *   - every tab shown on those pages,
 *   - ADDRESSES below: the addresses sellers have bookmarked or been sent, which must keep working
 *     however the menu is arranged.
 * A page passes when it loads without an error status, keeps the seller signed in, shows a page
 * heading and doesn't crash. Tabbed pages must also show which tab and which menu entry they are.
 *
 * Run (local dev, admin on :3001):
 *   cd e2e && npm install        # once
 *   SMOKE_SELLER_EMAIL=… SMOKE_SELLER_PASSWORD=… npm run pages
 *
 * Env:
 *   SMOKE_ADMIN_URL (default http://localhost:3001)
 *   SMOKE_SELLER_EMAIL / SMOKE_SELLER_PASSWORD   the owner of a TEST shop (it only reads pages)
 *   PAGES_ONLY=/settings   check only addresses that start with this (and the tabs found on them)
 *   SMOKE_HEADED=1   PW_CHROMIUM=/path/to/chromium
 *
 * Exit code 0 = every page passed. Failures are listed at the end; screenshots land in e2e/out/.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "out");
mkdirSync(OUT, { recursive: true });

const ADMIN = (process.env.SMOKE_ADMIN_URL ?? "http://localhost:3001").replace(/\/$/, "");
const EMAIL = process.env.SMOKE_SELLER_EMAIL;
const PASSWORD = process.env.SMOKE_SELLER_PASSWORD;
if (!EMAIL || !PASSWORD) {
  console.error("Set SMOKE_SELLER_EMAIL and SMOKE_SELLER_PASSWORD (owner of a test shop).");
  process.exit(2);
}

/** Addresses that must keep opening. Add to this list; don't remove from it without a redirect. */
const ADDRESSES = [
  "/", "/orders", "/orders?tab=shipping", "/checkout-links", "/products", "/inbox", "/customers",
  "/parcels", "/pos", "/launch", "/integrations", "/modules", "/inventory", "/inventory/branches", "/categories",
  "/reports", "/channels", "/reviews", "/automations", "/messages", "/campaigns", "/campaigns/broadcasts",
  "/discounts", "/gift-cards", "/marketing-studio", "/marketing-studio/photo", "/marketing-studio/video",
  "/marketing-studio/copywriter", "/marketing-studio/posts", "/workspace", "/workspace/approvals",
  "/workspace/seo", "/workspace/checkout", "/workspace/shipping", "/workspace/marketing",
  "/workspace/automations", "/agents", "/ai-studio", "/shop-builder", "/developers", "/help",
  "/settings", "/settings/shop", "/settings/payments", "/settings/delivery-shipping", "/settings/staff",
  "/settings/partner", "/settings/activity", "/settings/loyalty", "/settings/pos", "/settings/notifications",
  "/settings/subscription", "/settings/account", "/settings/whatsapp-agent", "/settings/tracking",
  "/settings/support", "/settings/branches", "/settings/wallet",
];
/** These leave the console shell on purpose (their own full-screen layout), so they have no menu. */
const NO_MENU = ["/pos", "/launch"];

const browser = await chromium.launch({ headless: process.env.SMOKE_HEADED !== "1", executablePath: process.env.PW_CHROMIUM || undefined });
// Desktop width: the sidebar is on screen, so its links and its "current page" mark can be read.
const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
await context.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
const page = await context.newPage();
const SLOW = 120_000; // dev servers compile each page on first visit
let crashes = [];
page.on("pageerror", (e) => crashes.push(String(e.message).split("\n")[0]));

await page.goto(`${ADMIN}/login`, { waitUntil: "networkidle", timeout: SLOW });
await page.getByLabel("Email", { exact: true }).fill(EMAIL);
await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
await page.locator('button[type="submit"]').click();
await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: SLOW });

const sameSite = (href) => href && href.startsWith(ADMIN);
const strip = (href) => href.replace(ADMIN, "") || "/";

/** Opens every folded sidebar group, then returns the sidebar's links. */
async function sidebarLinks() {
  await page.goto(`${ADMIN}/orders`, { waitUntil: "networkidle", timeout: SLOW });
  const menu = page.getByRole("navigation", { name: "Seller menu" });
  for (let i = 0; i < 12; i++) {
    const folded = menu.locator('button[aria-expanded="false"][aria-controls]');
    if ((await folded.count()) === 0) break;
    await folded.first().click();
  }
  return menu.locator("a[href]").evaluateAll((as) => as.map((a) => a.href));
}

const ONLY = process.env.PAGES_ONLY;
const queue = new Map(); // address -> where it was found
for (const a of ADDRESSES) if (!ONLY || a.startsWith(ONLY)) queue.set(a, "must keep working");
if (!ONLY) for (const href of await sidebarLinks()) if (sameSite(href) && !queue.has(strip(href))) queue.set(strip(href), "sidebar");

/** Opens an address. A dev server that is restarting refuses connections for a moment, so wait it out. */
async function open(address) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await page.goto(`${ADMIN}${address}`, { waitUntil: "networkidle", timeout: SLOW });
    } catch (error) {
      if (attempt >= 4 || !/ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_EMPTY_RESPONSE/.test(String(error?.message))) throw error;
      await new Promise((resolve) => setTimeout(resolve, 15_000));
    }
  }
}

const failures = [];
const seen = new Set();
let checked = 0;
while (true) {
  const next = [...queue.keys()].find((a) => !seen.has(a));
  if (!next) break;
  seen.add(next);
  crashes = [];
  const problems = [];
  let landed = next;
  try {
    const response = await open(next);
    landed = new URL(page.url()).pathname + new URL(page.url()).search;
    if (response && response.status() >= 400) problems.push(`answered ${response.status()}`);
    if (landed.startsWith("/login")) problems.push("sent the seller back to sign-in");
    const heading = page.locator("h1").first();
    await heading.waitFor({ timeout: 20_000 }).catch(() => problems.push("no page heading"));

    const inShell = !NO_MENU.some((p) => landed === p || landed.startsWith(`${p}/`) || landed.startsWith(`${p}?`));
    if (inShell && !problems.length) {
      // The menu shows where you are: one current entry (settings pages mark the settings list).
      const current = await page.getByRole("navigation", { name: "Seller menu" }).locator('[aria-current="page"]').count();
      if (current !== 1) problems.push(`${current} menu entries are marked as the current page`);
      // A tab bar, when there is one, marks exactly one tab, and its tabs join the queue.
      const tabs = page.getByRole("navigation", { name: "Section" });
      if (await tabs.count()) {
        const marked = await tabs.locator('[aria-current="page"]').count();
        if (marked !== 1) problems.push(`${marked} tabs are marked as the current tab`);
        for (const href of await tabs.locator("a[href]").evaluateAll((as) => as.map((a) => a.href))) {
          if (sameSite(href) && !queue.has(strip(href))) queue.set(strip(href), `tab on ${next}`);
        }
      }
    }
    if (crashes.length) problems.push(`page error: ${[...new Set(crashes)][0]}`);
  } catch (error) {
    problems.push(String(error?.message ?? error).split("\n")[0]);
  }
  checked++;
  if (problems.length) {
    failures.push({ address: next, from: queue.get(next), problems });
    console.error(`✗ ${next}${landed !== next ? ` → ${landed}` : ""}: ${problems.join("; ")}`);
    await page.screenshot({ path: path.join(OUT, `pages-fail-${failures.length}.png`) }).catch(() => null);
  } else {
    console.log(`✓ ${next}${landed !== next ? ` → ${landed}` : ""}`);
  }
}

await browser.close();
console.log(`\n${checked - failures.length}/${checked} pages passed.`);
if (failures.length) {
  console.log("Failed:");
  for (const f of failures) console.log(`  ${f.address} (${f.from}): ${f.problems.join("; ")}`);
}
process.exit(failures.length ? 1 : 0);
