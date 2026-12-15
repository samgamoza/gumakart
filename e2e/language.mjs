/**
 * Language: the console switches between English and Taglish and remembers the choice.
 *
 *   1. On the sign-in page, the switch turns the page to Taglish
 *   2. A reload keeps Taglish (the choice is saved, not just held in the page)
 *   3. After signing in, the menu and Home are in Taglish
 *   4. Switching back returns English
 *
 * Run (local dev, admin on :3001):
 *   cd e2e && npm install        # once
 *   SMOKE_SELLER_EMAIL=… SMOKE_SELLER_PASSWORD=… npm run language
 *
 * Env: SMOKE_ADMIN_URL (default http://localhost:3001), SMOKE_SELLER_EMAIL / SMOKE_SELLER_PASSWORD
 * (owner of a TEST shop; it only reads pages), SMOKE_HEADED=1, PW_CHROMIUM=/path/to/chromium.
 * Exit code 0 = every step passed. On a failure a screenshot lands in e2e/out/.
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

const browser = await chromium.launch({ headless: process.env.SMOKE_HEADED !== "1", executablePath: process.env.PW_CHROMIUM || undefined });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
await context.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
const page = await context.newPage();
const SLOW = 120_000; // dev servers compile each page on first visit
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e.message).split("\n")[0]));
// A page that renders one language on the server and another in the browser logs a hydration error.
page.on("console", (m) => m.type() === "error" && /hydrat/i.test(m.text()) && pageErrors.push(m.text().split("\n")[0]));

const results = [];
async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push(true);
    console.log(`✓ ${name} (${Date.now() - t0} ms)`);
  } catch (error) {
    results.push(false);
    console.error(`✗ ${name}: ${String(error?.message ?? error).split("\n")[0]}`);
    await page.screenshot({ path: path.join(OUT, `language-fail-${results.length}.png`), fullPage: true }).catch(() => null);
    throw error;
  }
}
/** The switch that is on screen (phones and desktop each draw their own). */
const languageSwitch = () => page.locator('[data-testid="language-toggle"]:visible').first();
const htmlLang = () => page.evaluate(() => document.documentElement.lang);

let failed = false;
try {
  await step("sign-in starts in English", async () => {
    await context.clearCookies();
    await page.goto(`${ADMIN}/login`, { waitUntil: "networkidle", timeout: SLOW });
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor({ timeout: SLOW });
    if ((await htmlLang()) !== "en") throw new Error(`page language is "${await htmlLang()}", expected "en"`);
  });

  await step("the switch turns sign-in to Taglish", async () => {
    await languageSwitch().click();
    await page.getByRole("button", { name: "Mag-sign in", exact: true }).waitFor({ timeout: SLOW });
    if ((await htmlLang()) !== "fil") throw new Error(`page language is "${await htmlLang()}", expected "fil"`);
  });

  await step("a reload keeps Taglish", async () => {
    await page.reload({ waitUntil: "networkidle", timeout: SLOW });
    await page.getByRole("button", { name: "Mag-sign in", exact: true }).waitFor({ timeout: SLOW });
  });

  await step("after signing in, the menu and Home are in Taglish", async () => {
    await page.getByLabel("Email", { exact: true }).fill(EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: SLOW });
    await page.goto(`${ADMIN}/orders`, { waitUntil: "networkidle", timeout: SLOW });
    await page.getByRole("button", { name: "Buksan ang menu" }).click();
    await page.getByRole("link", { name: "Tulong", exact: true }).waitFor({ timeout: SLOW });
    await page.getByRole("link", { name: "Modules at apps", exact: true }).waitFor({ timeout: SLOW });
  });

  await step("switching back returns English", async () => {
    await page.goto(`${ADMIN}/orders`, { waitUntil: "networkidle", timeout: SLOW });
    await languageSwitch().click();
    await page.getByRole("button", { name: "Open menu" }).waitFor({ timeout: SLOW });
    if ((await htmlLang()) !== "en") throw new Error(`page language is "${await htmlLang()}", expected "en"`);
  });

  await step("no page crashed or mismatched along the way", async () => {
    if (pageErrors.length) throw new Error(`Page errors: ${[...new Set(pageErrors)].slice(0, 3).join(" | ")}`);
  });
} catch {
  failed = true;
}

await browser.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} steps passed.`);
process.exit(failed ? 1 : 0);
