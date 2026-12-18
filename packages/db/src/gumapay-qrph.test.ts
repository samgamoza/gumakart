/** Phase 36e (migration 0059): GumaPay Scan to pay — off until tested, per-order QR, tenant scope. Local Postgres only. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { inArray } from "drizzle-orm";
import { crc16CcittFalse, merchantAccountFingerprint, parseQrph, serializeTlv } from "@gumakart/gumapay";
import { getDb } from "./client";
import { getScanToPayPayload, listQrphSources, removeQrphSource, saveQrphSource, verifyQrphSource } from "./queries/gumapay-qrph";
import { gumapayQrphSources, tenants } from "./schema/index";

const url = process.env.DATABASE_URL ?? "";
if (/neon\.tech|neon\.database|amazonaws|supabase|render\.com/i.test(url)) throw new Error("Refusing to run destructive tests against a hosted database.");
if (!url) throw new Error("DATABASE_URL is not set (use the local Postgres).");

const db = getDb();
const run = randomUUID().slice(0, 8);
const shop = { id: "" };
const other = { id: "" };

function code(account: string): string {
  const body = `${serializeTlv([
    { tag: "00", value: "01" },
    { tag: "01", value: "11" },
    { tag: "27", value: serializeTlv([{ tag: "00", value: "com.p2pqrpay" }, { tag: "03", value: account }]) },
    { tag: "53", value: "608" },
    { tag: "58", value: "PH" },
    { tag: "59", value: "MARIA D" },
  ])}6304`;
  return `${body}${crc16CcittFalse(body)}`;
}

before(async () => {
  for (const [t, label] of [[shop, "a"], [other, "b"]] as const) {
    const [row] = await db.insert(tenants).values({ slug: `test-qrph-${label}-${run}`, name: `QR ${label}`, status: "active" }).returning();
    t.id = row!.id;
  }
});

after(async () => {
  const tid = [shop.id, other.id];
  await db.delete(gumapayQrphSources).where(inArray(gumapayQrphSources.tenantId, tid)).catch(() => undefined);
  await db.delete(tenants).where(inArray(tenants.id, tid)).catch(() => undefined);
});

describe("GumaPay Scan to pay (36e)", () => {
  it("rejects a damaged code", async () => {
    // One account digit changed after the CRC was computed: the check digits no longer match.
    const bad = code("09171234417").replace("09171234417", "09181234417");
    const out = await saveQrphSource({ tenantId: shop.id, userId: null, accountKey: "gcash", payload: bad });
    assert.equal(out.ok, false);
  });

  it("stays off for buyers until the seller's test worked", async () => {
    const saved = await saveQrphSource({ tenantId: shop.id, userId: null, accountKey: "gcash", payload: code("09171234417") });
    assert.ok(saved.ok);
    const before = await getScanToPayPayload({ tenantId: shop.id, paymentMethod: "gcash", amountDue: "1250.00", orderNumber: "SUN-0043" });
    assert.equal(before, null);
    assert.equal(await verifyQrphSource({ tenantId: other.id, id: saved.source.id, userId: null }), false, "another shop can't turn it on");
    assert.equal(await verifyQrphSource({ tenantId: shop.id, id: saved.source.id, userId: null }), true);

    const payload = await getScanToPayPayload({ tenantId: shop.id, paymentMethod: "gcash", amountDue: "1250.00", orderNumber: "SUN-0043" });
    assert.ok(payload);
    const back = parseQrph(payload);
    const src = parseQrph(code("09171234417"));
    assert.ok(back.ok && src.ok);
    assert.equal(back.qr.fields.find((f) => f.tag === "54")?.value, "1250.00");
    assert.equal(merchantAccountFingerprint(back.qr), merchantAccountFingerprint(src.qr));
  });

  it("only for the matching account and never for COD, PayMongo-only methods or other shops", async () => {
    assert.equal(await getScanToPayPayload({ tenantId: shop.id, paymentMethod: "paymaya", amountDue: "100.00", orderNumber: "X" }), null);
    assert.equal(await getScanToPayPayload({ tenantId: shop.id, paymentMethod: "cod", amountDue: "100.00", orderNumber: "X" }), null);
    assert.equal(await getScanToPayPayload({ tenantId: shop.id, paymentMethod: "card", amountDue: "100.00", orderNumber: "X" }), null);
    assert.equal(await getScanToPayPayload({ tenantId: shop.id, paymentMethod: "gcash", amountDue: "0.00", orderNumber: "X" }), null);
    assert.equal(await getScanToPayPayload({ tenantId: other.id, paymentMethod: "gcash", amountDue: "100.00", orderNumber: "X" }), null);
  });

  it("a replaced code starts untested again; removing turns it off", async () => {
    const replaced = await saveQrphSource({ tenantId: shop.id, userId: null, accountKey: "gcash", payload: code("09179999999") });
    assert.ok(replaced.ok);
    assert.equal((await listQrphSources(shop.id)).length, 1);
    assert.equal(await getScanToPayPayload({ tenantId: shop.id, paymentMethod: "gcash", amountDue: "10.00", orderNumber: "X" }), null);
    assert.equal(await removeQrphSource({ tenantId: shop.id, id: replaced.source.id, userId: null }), true);
    assert.equal((await listQrphSources(shop.id)).length, 0);
  });
});
