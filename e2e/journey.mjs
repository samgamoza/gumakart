/**
 * Journey: one new seller and two buyers, end to end, with the database checked after every step.
 *
 * The other scripts check one side at a time. This one checks that the seller console, the buyer
 * pages and the database agree with each other: what the seller saves is what the buyer sees,
 * what the buyer does shows up for the seller, and every number lands in the database right.
 *
 *   Seller (phone screen)                         Buyer (phone screen, separate browser)
 *   1. signs up with a mobile number + code
 *   2. describes the business
 *   3. adds a first product with a photo
 *   4. turns on GCash and cash on delivery
 *   5. gets a checkout link, lands on Home
 *   6. sees the product and link in the console  7. opens the link: right shop, product, price
 *                                                 8. orders with cash on delivery to an address
 *                                                 9. confirms the COD order from the order page
 *  10. sees "buyer confirmed", taps Mark packed
 *                                                11. orders again with GCash, uploads a receipt
 *  12. confirms the GCash payment               13. order page shows the payment confirmed
 *  14. no page crashed on either side
 *
 * Database checks along the way: the shop, owner and onboarding state; the product price, photo
 * and stock; the link's settings and counters; each order's items, delivery fee, total, payment
 * method, states and buyer record; stock going down per order; and whether a delivery was booked.
 *
 * Run (local dev only: it creates a shop and orders on the database the apps use):
 *   cd e2e && npm install          # once
 *   npm run journey
 *
 * Env:
 *   SMOKE_ADMIN_URL (default http://localhost:3011)  SMOKE_WEB_URL (default http://localhost:3010)
 *   JOURNEY_DATABASE_URL           defaults to DATABASE_URL in ../.env (the one the apps use)
 *   SMOKE_HEADED=1  PW_CHROMIUM=/path/to/chromium  SMOKE_VERBOSE=1
 *
 * Safety: it refuses any app address that isn't localhost, and any database whose host appears in
 * ../.env.before-neon.local (the live database). It needs dev mode SMS/email (no provider set), so
 * the signup code comes back to the page. Each run leaves one "Journey Test …" shop behind.
 * Exit code 0 = every check passed. Failures are listed; screenshots land in e2e/out/.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "out");
mkdirSync(OUT, { recursive: true });

const ADMIN = (process.env.SMOKE_ADMIN_URL ?? "http://localhost:3011").replace(/\/$/, "");
const WEB = (process.env.SMOKE_WEB_URL ?? "http://localhost:3010").replace(/\/$/, "");
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
if (!LOCAL.test(ADMIN) || !LOCAL.test(WEB)) {
  console.error("Journey runs on local dev only: it creates a shop and orders. Point both apps at localhost.");
  process.exit(2);
}

function envValue(file, key) {
  if (!existsSync(file)) return null;
  const line = readFileSync(file, "utf8").split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
  return line ? line.slice(key.length + 1).replace(/^["']|["']$/g, "").trim() : null;
}
const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/-pooler(?=\.)/, "");
  } catch {
    return null;
  }
};
const DB_URL = process.env.JOURNEY_DATABASE_URL ?? envValue(path.join(here, "..", ".env"), "DATABASE_URL");
if (!DB_URL) {
  console.error("No database address: set JOURNEY_DATABASE_URL or DATABASE_URL in ../.env.");
  process.exit(2);
}
const liveFile = path.join(here, "..", ".env.before-neon.local");
const liveHosts = existsSync(liveFile)
  ? [...readFileSync(liveFile, "utf8").matchAll(/postgres(?:ql)?:\/\/[^\s"']+/g)].map((m) => hostOf(m[0])).filter(Boolean)
  : [];
if (liveHosts.includes(hostOf(DB_URL))) {
  console.error("That database is the live one (it matches .env.before-neon.local). Journey only runs on a test database.");
  process.exit(2);
}
const sql = neon(DB_URL);

const stamp = new Date().toISOString().replace(/\D/g, "").slice(2, 14);
const seller = {
  phone: `917${stamp.slice(-7)}`,
  shop: `Journey Test ${stamp}`,
  product: `Journey Ube Halaya ${stamp.slice(-4)}`,
  price: 250,
  stock: 10,
  gcashNumber: "0917 555 0101",
  gcashName: "Journey T.",
};
const buyer = { name: `Journey Buyer ${stamp.slice(-4)}`, phone: `0918${stamp.slice(-7)}` };
const SLOW = 120_000; // dev servers compile each page on first visit
const state = {};
const results = [];
const verbose = (m) => process.env.SMOKE_VERBOSE === "1" && console.log(`    · ${m}`);

// A step stops the run when it fails (later steps need it). A check only records the problem.
async function step(name, page, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✓ ${name} (${Date.now() - t0} ms)`);
  } catch (error) {
    const line = String(error?.message ?? error).split("\n")[0];
    results.push({ name, ok: false, error: line });
    console.error(`✗ ${name}: ${line}`);
    if (page) await page.screenshot({ path: path.join(OUT, `journey-fail-${results.length}.png`), fullPage: true }).catch(() => null);
    throw error;
  }
}
// For steps later steps don't depend on: record the failure and carry on.
async function softStep(name, page, fn) {
  try {
    await step(name, page, fn);
  } catch {
    /* recorded by step() */
  }
}
function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), error: ok ? undefined : detail });
  console[ok ? "log" : "error"](`  ${ok ? "✓" : "✗"} ${name}${ok ? "" : `: ${detail}`}`);
}
function note(name, detail) {
  results.push({ name, ok: true, info: detail });
  console.log(`  · ${name}: ${detail}`);
}
const money = (v) => Math.round(Number(v ?? 0) * 100) / 100;

// Use Playwright's own browser when it's downloaded; otherwise any Chromium a newer Playwright left
// in the same folder, so the run doesn't need a separate download.
function findChromium() {
  if (process.env.PW_CHROMIUM) return process.env.PW_CHROMIUM;
  if (existsSync(chromium.executablePath())) return undefined;
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(process.env.LOCALAPPDATA ?? path.join(process.env.HOME ?? "", ".cache"), "ms-playwright");
  if (!existsSync(root)) return undefined;
  const builds = readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
  for (const d of builds) {
    for (const rel of ["chrome-win64/chrome.exe", "chrome-win/chrome.exe", "chrome-linux64/chrome", "chrome-linux/chrome", "chrome-mac/Chromium.app/Contents/MacOS/Chromium"]) {
      const exe = path.join(root, d, rel);
      if (existsSync(exe)) return exe;
    }
  }
  return undefined;
}
const executablePath = findChromium();
if (executablePath) verbose(`browser: ${executablePath}`);
const browser = await chromium.launch({ headless: process.env.SMOKE_HEADED !== "1", executablePath }).catch((e) => {
  console.error(`Couldn't start a browser. Download one once with:  npx playwright install chromium\n${String(e.message).split("\n")[0]}`);
  process.exit(2);
});
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const sellerCtx = await browser.newContext(phone);
const buyerCtx = await browser.newContext(phone);
const errors = { seller: [], buyer: [] };
for (const [who, ctx] of [["seller", sellerCtx], ["buyer", buyerCtx]]) {
  await ctx.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
  ctx.on("page", (p) => p.on("pageerror", (e) => errors[who].push(String(e.message).split("\n")[0])));
}
const s = await sellerCtx.newPage();
const b = await buyerCtx.newPage();
for (const [who, p] of [["seller", s], ["buyer", b]]) p.on("pageerror", (e) => errors[who].push(String(e.message).split("\n")[0]));

const photo = path.join(OUT, "journey-photo.png");
// 64×64 green square: big enough to be a real image, small enough to upload fast.
writeFileSync(
  photo,
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAQ0lEQVR42u3PQREAAAgDINc/tFbw5wcSkFTSl9V5MzAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDBYGw8uIgNAe+zcKgAAAABJRU5ErkJggg==",
    "base64"
  )
);

/**
 * Waits up to `ms` for the order to reach a state (a seller action saves after the click returns), and
 * notes how long it took so a slow action still shows up in the output.
 */
async function waitForOrder(orderNumber, done, label, ms = 20_000) {
  const start = Date.now();
  let o = await dbOrder(orderNumber);
  while (!done(o) && Date.now() - start < ms) {
    await new Promise((r) => setTimeout(r, 500));
    o = await dbOrder(orderNumber);
  }
  note(`${label} saved after`, done(o) ? `${((Date.now() - start) / 1000).toFixed(1)} s` : `not within ${ms / 1000} s`);
  return o;
}

async function dbOrder(orderNumber) {
  const [o] = await sql`
    select o.id, o.order_number, o.subtotal, o.delivery_fee, o.discount, o.tax, o.total, o.payment_method,
           o.order_state, o.payment_state, o.fulfillment_state, o.delivery_type, o.cod_confirmation,
           o.cod_confirmed_by, o.guest_phone, o.guest_name, o.customer_record_id, o.checkout_link_id,
           o.delivery_address_json, o.access_token
    from orders o where o.tenant_id = ${state.tenantId} and o.order_number = ${orderNumber}`;
  return o ?? null;
}
const productStock = async () =>
  Number((await sql`select coalesce(sum(stock_qty), 0) as n from product_variants where product_id = ${state.productId}`)[0].n);

async function buyerOrders(method) {
  verbose(`open /c/${state.linkCode}`);
  await b.goto(`${WEB}/c/${state.linkCode}`, { waitUntil: "networkidle", timeout: SLOW });
  await b.getByPlaceholder("Juan dela Cruz").fill(buyer.name);
  await b.getByPlaceholder("0917 123 4567").fill(buyer.phone);
  const deliver = b.getByRole("radiogroup", { name: "Delivery o pickup" }).getByText("Ipa-deliver");
  if (await deliver.count()) await deliver.click();
  if (await b.getByText("Region", { exact: true }).count()) {
    // Pick the first real option at each level; each level loads after the one above it.
    for (const label of ["Region", "Province", "City / Municipality", "Barangay"]) {
      let sel = b.locator("select").and(b.getByLabel(label, { exact: true }));
      if (!(await sel.count())) {
        if (!state.unlabelled?.includes(label)) (state.unlabelled ??= []).push(label);
        sel = b.getByText(label, { exact: true }).locator("xpath=ancestor::*[.//select][1]").locator("select").first();
      }
      await sel.locator("option:not([value=''])").first().waitFor({ state: "attached", timeout: 60_000 });
      await b.waitForFunction((el) => !el.disabled, await sel.elementHandle(), { timeout: 30_000 });
      const value = await sel.locator("option:not([value=''])").first().getAttribute("value");
      await sel.selectOption(value);
      verbose(`${label}: ${await sel.locator("option:checked").textContent()}`);
    }
    const street = b.getByPlaceholder(/street|kalye|blk|house/i).first();
    if (await street.count()) await street.fill("123 Journey St.");
    // Wait for the delivery fee (or the "add your address" hint to stay).
    await b.getByText(/^Delivery (₱|libre)/).first().waitFor({ timeout: 60_000 }).catch(() => null);
  }
  verbose(`pay with ${method}`);
  await b.getByRole("radio", { name: method === "cod" ? /Cash on delivery|Cash on pickup|COD/ : /GCash/ }).first().click();
  const shownTotal = await b.locator(".fixed.bottom-0 p.text-lg").first().textContent().catch(() => null);
  await b.getByRole("button", { name: "I-place ang order" }).last().click();
  await b.waitForURL(/\/orders\//, { timeout: SLOW });
  const orderNumber = decodeURIComponent(new URL(b.url()).pathname.split("/").pop());
  return { orderNumber, shownTotal: shownTotal ? Number(shownTotal.replace(/[^\d.]/g, "")) : null };
}

let failed = false;
try {
  // ── Seller: signup ─────────────────────────────────────────────────────────
  await step("1. seller signs up with a mobile number and code", s, async () => {
    await s.goto(`${ADMIN}/signup`, { waitUntil: "networkidle", timeout: SLOW });
    // The page can re-render as it finishes loading and drop what was typed: retype until it sticks.
    const phoneBox = s.locator("#signupPhone");
    for (let i = 0; i < 5; i++) {
      await phoneBox.fill(seller.phone);
      await s.waitForTimeout(500);
      if ((await phoneBox.inputValue()).replace(/\D/g, "").endsWith(seller.phone)) break;
    }
    await s.getByRole("button", { name: "Send code" }).click();
    const shown = await Promise.race([
      s.locator("#code").waitFor({ timeout: SLOW }).then(() => null),
      s.locator('[role="alert"]').first().waitFor({ timeout: SLOW }).then(() => s.locator('[role="alert"]').first().innerText()),
    ]);
    if (shown) throw new Error(`Signup said: ${shown}`);
    const code = await s.locator("#code").inputValue();
    if (!/^\d{6}$/.test(code)) throw new Error("No dev code came back. This needs dev mode SMS (no SMS provider configured).");
    await s.getByRole("button", { name: "Continue", exact: true }).click();
    await s.locator("#shopName").waitFor({ timeout: SLOW });
  });

  await step("2. seller describes the business", s, async () => {
    await s.locator("#shopName").fill(seller.shop);
    const mobile = await s.locator("#mobile").inputValue();
    check("signup number is carried into the alerts number", mobile.replace(/\D/g, "").endsWith(seller.phone), `got "${mobile}"`);
    await s.getByRole("button", { name: /Sari-sari|Food|Kakanin|Clothing|Beauty/ }).first().click().catch(async () => {
      const sel = s.locator("select").first();
      await sel.selectOption(await sel.locator("option:not([value=''])").first().getAttribute("value"));
    });
    await s.getByRole("button", { name: "Facebook", exact: true }).click().catch(() => null);
    await s.getByRole("button", { name: "Continue", exact: true }).click();
    await s.waitForURL(/\/onboarding/, { timeout: SLOW });

    const [t] = await sql`
      select t.id, t.name, t.slug, t.category from tenants t where t.name = ${seller.shop}`;
    if (!t) throw new Error("No shop row was created.");
    state.tenantId = t.id;
    state.slug = t.slug;
    check("db: shop has a category", Boolean(t.category), "category is empty");
    check("db: shop link name was picked from the shop name", /^journey-test/.test(t.slug), `slug is ${t.slug}`);
    const owners = await sql`select phone, staff_role, phone_verified_at from users where tenant_id = ${state.tenantId}`;
    const owner = owners.find((o) => String(o.phone ?? "").replace(/\D/g, "").endsWith(seller.phone));
    check("db: owner account saved with the signup number", Boolean(owner), `${owners.length} users, phones hidden`);
    if (owner) check("db: owner's number is marked verified", Boolean(owner.phone_verified_at), "phone_verified_at is empty");
  });

  await step("3. seller adds a first product with a photo", s, async () => {
    await s.locator('input[type="file"]').first().setInputFiles(photo);
    await s.locator("form img").first().waitFor({ timeout: 60_000 });
    await s.locator("#pname").fill(seller.product);
    await s.locator("#pprice").fill(String(seller.price));
    await s.locator("#pstock").fill(String(seller.stock));
    await s.getByRole("button", { name: "Continue", exact: true }).click();
    await s.getByRole("heading", { name: "How you get paid" }).waitFor({ timeout: SLOW });

    const [p] = await sql`select id, base_price, metadata_json from products where tenant_id = ${state.tenantId} and title = ${seller.product}`;
    if (!p) throw new Error("No product row was created.");
    state.productId = p.id;
    check("db: product price", money(p.base_price) === seller.price, `base_price ${p.base_price}`);
    const images = await sql`select * from product_images where product_id = ${p.id}`;
    check("db: product photo saved", images.length > 0, "no product_images row for the product");
    state.stock0 = await productStock();
    check("db: product stock", state.stock0 === seller.stock, `stock ${state.stock0}`);
  });

  await step("4. seller turns on GCash and cash on delivery", s, async () => {
    await s.getByLabel("GCash number").fill(seller.gcashNumber);
    await s.getByLabel("GCash account name").fill(seller.gcashName);
    const cod = s.locator("label", { hasText: "Cash on delivery" }).locator("input[type=checkbox]");
    if (!(await cod.isChecked())) await cod.check();
    await s.getByRole("button", { name: "Continue", exact: true }).click();
    await s.getByRole("heading", { name: "Your checkout link is ready" }).waitFor({ timeout: SLOW });
  });

  await step("5. seller gets a checkout link and lands on Home", s, async () => {
    await s.getByRole("button", { name: "Go to my dashboard" }).waitFor({ timeout: SLOW });
    const [l] = await sql`select id, code, active, delivery_mode, view_count, order_count from checkout_links where tenant_id = ${state.tenantId}`;
    if (!l) throw new Error("No checkout link row was created.");
    state.linkId = l.id;
    state.linkCode = l.code;
    check("db: link is active", l.active === true, `active ${l.active}`);
    check("db: link offers delivery", ["delivery", "both"].includes(l.delivery_mode), `delivery_mode ${l.delivery_mode}`);
    const items = await sql`select product_id from checkout_link_items where link_id = ${l.id}`;
    check("db: link holds the product", items.length === 1 && items[0].product_id === state.productId, `${items.length} items`);
    await s.getByRole("button", { name: "Go to my dashboard" }).click();
    const reached = await s.waitForURL((u) => new URL(u).pathname === "/", { timeout: 45_000 }).then(() => true, () => false);
    check("'Go to my dashboard' opens Home", reached, `still on ${new URL(s.url()).pathname} after 45 s (the button kept spinning)`);
    if (!reached) await s.goto(`${ADMIN}/`, { waitUntil: "networkidle", timeout: SLOW });
    const [done] = await sql`select (settings_json->'onboarding'->>'step')::int as step from tenants where id = ${state.tenantId}`;
    check("db: onboarding saved as finished (step 4)", done?.step === 4, `onboarding step ${done?.step}`);
    await s.getByText(seller.shop).first().waitFor({ timeout: SLOW });
  });

  await step("6. seller sees the product and the link in the console", s, async () => {
    await s.goto(`${ADMIN}/products`, { waitUntil: "networkidle", timeout: SLOW });
    await s.getByText(seller.product).first().waitFor({ timeout: SLOW });
    await s.goto(`${ADMIN}/checkout-links`, { waitUntil: "networkidle", timeout: SLOW });
    await s.getByText(seller.product).first().waitFor({ timeout: SLOW });
  });

  // ── Buyer: the link ────────────────────────────────────────────────────────
  await step("7. buyer opens the link: right shop, product and price", b, async () => {
    await b.goto(`${WEB}/c/${state.linkCode}`, { waitUntil: "networkidle", timeout: SLOW });
    await b.getByText(seller.product).first().waitFor({ timeout: SLOW });
    check("buyer sees the shop name", (await b.getByText(seller.shop).count()) > 0, "shop name not on the link page");
    check("buyer sees the price", (await b.getByText(/₱\s?250(\.00)?/).count()) > 0, "₱250 not on the link page");
    await b.waitForTimeout(1500);
    const [l] = await sql`select view_count, start_count from checkout_links where id = ${state.linkId}`;
    check("db: link view was counted", Number(l.view_count) >= 1, `view_count ${l.view_count}`);
  });

  await step("8. buyer orders with cash on delivery", b, async () => {
    const { orderNumber, shownTotal } = await buyerOrders("cod");
    state.cod = orderNumber;
    check("address dropdowns are tied to their labels", !state.unlabelled, `no label for: ${state.unlabelled?.join(", ")}`);
    const o = await dbOrder(orderNumber);
    if (!o) throw new Error(`Order ${orderNumber} is not in the database.`);
    state.codId = o.id;
    const sum = money(Number(o.subtotal) + Number(o.delivery_fee) - Number(o.discount ?? 0) + Number(o.tax ?? 0));
    check("db: COD subtotal is the product price", money(o.subtotal) === seller.price, `subtotal ${o.subtotal}`);
    check("db: COD total = subtotal + delivery fee", money(o.total) === sum, `total ${o.total}, parts add to ${sum}`);
    if (shownTotal != null) check("buyer was shown the same total that was saved", money(shownTotal) === money(o.total), `shown ₱${shownTotal}, saved ₱${o.total}`);
    check("db: COD payment method", o.payment_method === "cod", `payment_method ${o.payment_method}`);
    check("db: COD payment state is due", o.payment_state === "cod_due", `payment_state ${o.payment_state}`);
    check("db: delivery order has an address", o.delivery_type === "delivery" && o.delivery_address_json, `type ${o.delivery_type}`);
    check("db: order is tied to the link", o.checkout_link_id === state.linkId, `checkout_link_id ${o.checkout_link_id}`);
    check("db: buyer phone saved in the standard 09 form", /^09\d{9}$/.test(String(o.guest_phone ?? "")), `guest_phone is not 09XXXXXXXXX`);
    check("db: buyer added to the shop's customers", Boolean(o.customer_record_id), "customer_record_id is empty");
    note("delivery fee charged", `₱${money(o.delivery_fee)}`);
    const items = await sql`select quantity, unit_price, line_total from order_items where order_id = ${o.id}`;
    check("db: one order line, qty 1 at ₱250", items.length === 1 && items[0].quantity === 1 && money(items[0].unit_price) === seller.price, JSON.stringify(items));
    const [l] = await sql`select order_count from checkout_links where id = ${state.linkId}`;
    check("db: link order count is 1", Number(l.order_count) === 1, `order_count ${l.order_count}`);
    const stock = await productStock();
    check("db: stock went down by 1", stock === state.stock0 - 1, `stock ${state.stock0} → ${stock}`);
    state.stock1 = stock;
  });

  await step("9. buyer confirms the COD order from the order page", b, async () => {
    const yes = b.getByRole("button", { name: /Oo, i-confirm ang order ko|Yes, confirm my order/ });
    await yes.waitFor({ timeout: SLOW });
    await yes.click();
    await b.getByText(/Salamat! Confirmed na ang order mo|Thanks! Your order is confirmed/).waitFor({ timeout: SLOW });
    const o = await dbOrder(state.cod);
    check("db: COD confirmed by the buyer", o.cod_confirmation === "confirmed" && o.cod_confirmed_by === "buyer", `${o.cod_confirmation} by ${o.cod_confirmed_by}`);
  });

  // ── Seller: the COD order ──────────────────────────────────────────────────
  await softStep("10. seller sees 'buyer confirmed' and marks it packed", s, async () => {
    await s.goto(`${ADMIN}/orders`, { waitUntil: "networkidle", timeout: SLOW });
    const api = await s.evaluate(async () => {
      const r = await fetch("/api/orders", { cache: "no-store" });
      return { status: r.status, body: (await r.text()).slice(0, 160) };
    });
    if (api.status !== 200) throw new Error(`The console's order list API failed (${api.status}): ${api.body}. See the admin server log.`);
    const row = s.locator(`li#order-${state.codId}`);
    if (!(await row.count())) {
      // The order may sit under another tab; open each until it shows.
      for (const tab of await s.getByRole("tab").all()) {
        await tab.click();
        await s.waitForTimeout(800);
        if (await row.count()) break;
      }
    }
    await row.waitFor({ timeout: SLOW });
    check("console shows the buyer's confirmation", (await row.getByText(/buyer confirmed/i).count()) > 0, `row says: ${(await row.innerText()).slice(0, 160).replace(/\s+/g, " ")}`);
    check("console shows the saved total", (await row.getByText(new RegExp(`₱\\s?${Math.trunc((await dbOrder(state.cod)).total)}`)).count()) > 0, "total not on the row");
    await row.getByRole("button", { name: "Mark packed" }).first().click();
    const o = await waitForOrder(state.cod, (x) => x.fulfillment_state === "ready" || x.fulfillment_state === "booked", "packed");
    check("db: COD order is packed", o.fulfillment_state === "ready" || o.fulfillment_state === "booked", `fulfillment_state ${o.fulfillment_state}`);
    const deliveries = await sql`select status, courier_name from deliveries where order_id = ${o.id}`;
    note(
      "rider booking after packing",
      deliveries.length ? `${deliveries.map((d) => `${d.courier_name ?? "?"}: ${d.status}`).join(", ")}` : `none booked (fulfillment_state ${o.fulfillment_state}; local dev has no courier keys)`
    );
  });

  // ── Buyer: GCash ───────────────────────────────────────────────────────────
  await step("11. buyer orders with GCash and uploads the receipt", b, async () => {
    const { orderNumber } = await buyerOrders("gcash");
    state.gcash = orderNumber;
    const o = await dbOrder(orderNumber);
    if (!o) throw new Error(`Order ${orderNumber} is not in the database.`);
    state.gcashId = o.id;
    check("db: GCash order waits for payment", ["pending", "pending_review", "unpaid", "awaiting"].some((x) => String(o.payment_state).includes(x)) || o.payment_state !== "paid", `payment_state ${o.payment_state}`);
    check("buyer sees the shop's GCash number", (await b.getByText(/0917\s?555\s?0101/).count()) > 0, "GCash number not on the order page");
    await b.locator('input[type="file"]').first().setInputFiles(photo);
    await b.getByText(/Replace screenshot|Palitan ang screenshot/).first().waitFor({ timeout: 60_000 });
    await b.getByRole("button", { name: /I paid|Nagbayad na ako/ }).click();
    await b.getByText(/Proof saved|Na-save ang proof|Natanggap ng shop ang payment details/).first().waitFor({ timeout: 60_000 });
    const after = await dbOrder(orderNumber);
    note("GCash payment state after the receipt", after.payment_state);
    const [l] = await sql`select order_count from checkout_links where id = ${state.linkId}`;
    check("db: link order count is 2", Number(l.order_count) === 2, `order_count ${l.order_count}`);
    check("db: stock went down again", (await productStock()) === state.stock1 - 1, `stock ${await productStock()}`);
  });

  await softStep("12. seller confirms the GCash payment", s, async () => {
    await s.goto(`${ADMIN}/orders`, { waitUntil: "networkidle", timeout: SLOW });
    const api = await s.evaluate(async () => (await fetch("/api/orders", { cache: "no-store" })).status);
    if (api !== 200) throw new Error(`The console's order list API failed (${api}). See the admin server log.`);
    const row = s.locator(`li#order-${state.gcashId}`);
    if (!(await row.count())) {
      for (const tab of await s.getByRole("tab").all()) {
        await tab.click();
        await s.waitForTimeout(800);
        if (await row.count()) break;
      }
    }
    await row.waitFor({ timeout: SLOW });
    check("console shows the receipt is waiting to be checked", (await row.getByText(/Check payment/).count()) > 0, `row says: ${(await row.innerText()).slice(0, 160).replace(/\s+/g, " ")}`);
    s.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: /^(Confirm payment|Mark as paid)$/ }).first().click();
    const confirmDialog = s.getByRole("dialog").getByRole("button", { name: /Confirm|Yes/ });
    if (await confirmDialog.count().catch(() => 0)) await confirmDialog.first().click();
    const o = await waitForOrder(state.gcash, (x) => x.payment_state === "paid", "payment confirmed");
    check("db: GCash order is paid", o.payment_state === "paid", `payment_state ${o.payment_state}`);
  });

  if (results.some((r) => r.name.startsWith("12.") && r.ok)) await step("13. buyer's order page shows the payment confirmed", b, async () => {
    await b.reload({ waitUntil: "networkidle", timeout: SLOW });
    const paid = b.getByText(/Kumpirmado ang bayad|Payment confirmed|Bayad na|^Paid$/).first();
    check("buyer sees the payment confirmed", await paid.waitFor({ timeout: 30_000 }).then(() => true, () => false), "no paid status on the order page");
  });
} catch {
  failed = true;
}

check("14. no page crashed (seller)", errors.seller.length === 0, [...new Set(errors.seller)].slice(0, 3).join(" | "));
check("14. no page crashed (buyer)", errors.buyer.length === 0, [...new Set(errors.buyer)].slice(0, 3).join(" | "));
await browser.close();

const bad = results.filter((r) => !r.ok);
console.log(`\n${results.length - bad.length}/${results.length} checks passed${failed ? " (stopped early at a failed step)" : ""}.`);
if (state.tenantId) console.log(`Test shop left on the test database: "${seller.shop}"${state.cod ? `, orders ${state.cod}${state.gcash ? ` and ${state.gcash}` : ""}` : ""}.`);
if (bad.length) console.log(`\nProblems:\n${bad.map((r) => `  ✗ ${r.name}: ${r.error}`).join("\n")}`);
writeFileSync(path.join(OUT, "journey-last-run.json"), JSON.stringify({ at: new Date().toISOString(), admin: ADMIN, web: WEB, results }, null, 2));
process.exit(bad.length ? 1 : 0);
