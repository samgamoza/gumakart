/**
 * First link: a brand-new seller signs up and reaches a checkout link they can share.
 *
 *   1. Signs up with email (name, email, password)   4. Says how buyers pay (cash on delivery)
 *   2. Confirms the email code                        5. Gets a checkout link
 *   3. Describes the business, adds a first product   6. Lands on the dashboard; the link is listed
 *
 * This is the path every new seller takes, so run it before and after changing signup,
 * the setup wizard or the navigation.
 *
 * Run (local dev, admin on :3001):
 *   cd e2e && npm install        # once
 *   npm run first-link
 *
 * Env:
 *   SMOKE_ADMIN_URL (default http://localhost:3001)
 *   FIRST_LINK_ALLOW_REMOTE=1    needed for any host but localhost: every run creates a real shop
 *   SMOKE_HEADED=1               watch it run
 *   PW_CHROMIUM=/path/to/chromium   optional browser binary
 *
 * It needs dev mode email (no mail provider configured), where the signup API hands the code
 * back to the page. Each run leaves one "First Link Test …" shop behind on the database the
 * admin app is using, so point the app at a test database.
 * Exit code 0 = every step passed. On a failure a screenshot lands in e2e/out/.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "out");
mkdirSync(OUT, { recursive: true });

const ADMIN = (process.env.SMOKE_ADMIN_URL ?? "http://localhost:3001").replace(/\/$/, "");
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(ADMIN) && process.env.FIRST_LINK_ALLOW_REMOTE !== "1") {
  console.error("Refusing to run against a host that isn't localhost without FIRST_LINK_ALLOW_REMOTE=1: every run creates a real shop.");
  process.exit(2);
}

const stamp = new Date().toISOString().replace(/\D/g, "").slice(2, 14);
const seller = {
  name: "First Link Tester",
  email: `first-link-${stamp}@example.com`,
  password: `Fl-${randomBytes(12).toString("base64url")}9!`,
  shop: `First Link Test ${stamp}`,
  mobile: `0917${stamp.slice(-7)}`,
  product: `Test Ube Halaya ${stamp.slice(-4)}`,
};

const results = [];
async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✓ ${name} (${Date.now() - t0} ms)`);
  } catch (error) {
    const line = String(error?.message ?? error).split("\n")[0];
    results.push({ name, ok: false, error: line });
    console.error(`✗ ${name}: ${line}`);
    await page.screenshot({ path: path.join(OUT, `first-link-fail-${results.length}.png`), fullPage: true }).catch(() => null);
    throw error;
  }
}

const browser = await chromium.launch({ headless: process.env.SMOKE_HEADED !== "1", executablePath: process.env.PW_CHROMIUM || undefined });
// A phone-sized screen: most sellers sign up on their phone.
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
await context.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e.message).split("\n")[0]));
const SLOW = 120_000; // dev servers compile each page on first visit

let failed = false;
try {
  await step("opens signup and asks for an email code", async () => {
    await page.goto(`${ADMIN}/signup`, { waitUntil: "networkidle", timeout: SLOW });
    await page.getByLabel("Your name").fill(seller.name);
    await page.getByLabel("Email", { exact: true }).fill(seller.email);
    await page.getByLabel("Password", { exact: true }).fill(seller.password);
    await page.getByRole("button", { name: "Send code" }).click();
    await page.getByLabel("6-digit code").waitFor({ timeout: SLOW });
  });

  await step("confirms the email code", async () => {
    const code = await page.getByLabel("6-digit code").inputValue();
    if (!/^\d{6}$/.test(code)) {
      throw new Error("The page did not receive a dev code. This test needs dev mode email (no mail provider configured).");
    }
    await page.getByRole("button", { name: "Verify email" }).click();
    await page.getByLabel("Shop or business name").waitFor({ timeout: SLOW });
  });

  await step("describes the business", async () => {
    await page.getByLabel("Shop or business name").fill(seller.shop);
    await page.getByLabel("Mobile number").fill(seller.mobile);
    const category = page.locator('select[name="category"]');
    const firstOption = await category.locator("option:not([value=''])").first().getAttribute("value");
    await category.selectOption(firstOption);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForURL(/\/onboarding/, { timeout: SLOW });
  });

  await step("adds a first product", async () => {
    await page.getByLabel("Product name").fill(seller.product);
    await page.getByLabel("Price (₱)").fill("250");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("heading", { name: "How you get paid" }).waitFor({ timeout: SLOW });
  });

  await step("turns on cash on delivery", async () => {
    const cod = page.getByRole("checkbox", { name: /Cash on delivery/ });
    if (!(await cod.isChecked())) await cod.check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("heading", { name: "Your checkout link is ready" }).waitFor({ timeout: SLOW });
  });

  await step("gets a checkout link to share", async () => {
    await page.getByRole("button", { name: "Go to my dashboard" }).waitFor({ timeout: SLOW });
    const links = await page.evaluate(async () => (await fetch("/api/checkout-links", { cache: "no-store" })).json());
    if (!links?.ok || !Array.isArray(links.links) || links.links.length < 1) throw new Error(`No checkout link was created: ${JSON.stringify(links)?.slice(0, 160)}`);
    seller.linkCode = links.links[0].code;
    if (!seller.linkCode) throw new Error("The new link has no code.");
  });

  await step("lands on the dashboard", async () => {
    await page.getByRole("button", { name: "Go to my dashboard" }).click();
    await page.waitForURL((u) => u.pathname === "/", { timeout: SLOW });
    await page.getByRole("heading", { name: seller.shop }).waitFor({ timeout: SLOW });
  });

  await step("sees the link under Checkout links", async () => {
    await page.goto(`${ADMIN}/checkout-links`, { waitUntil: "networkidle", timeout: SLOW });
    await page.getByText(seller.product).first().waitFor({ timeout: SLOW });
  });

  await step("no page crashed along the way", async () => {
    if (pageErrors.length) throw new Error(`Page errors: ${[...new Set(pageErrors)].slice(0, 3).join(" | ")}`);
  });
} catch {
  failed = true;
}

await browser.close();
const created = results.some((r) => r.ok && r.name === "describes the business");
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} steps passed.${created ? ` Shop created: "${seller.shop}" (${seller.email}).` : " No shop was created."}`);
process.exit(failed ? 1 : 0);
