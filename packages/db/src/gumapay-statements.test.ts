/**
 * Phase 36a (migration 0058): GumaPay statement import — duplicates, tenant scope, delete, retention.
 * Local Postgres only, like the other integration tests.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { normalizeStatement, readStatement, sha256Hex, type ColumnMap, type NormalizeResult } from "@gumakart/gumapay";
import { getDb } from "./client";
import {
  clearOldStatementNames,
  countGumapayLines,
  deleteStatementImport,
  findKnownInboundReferences,
  findSavedColumnMap,
  listGumapayReceivingAccounts,
  listStatementImports,
  saveStatementImport,
} from "./queries/gumapay-statements";
import { gumapayStatementImports, gumapayTransactions, tenants } from "./schema/index";

const url = process.env.DATABASE_URL ?? "";
if (/neon\.tech|neon\.database|amazonaws|supabase|render\.com/i.test(url)) throw new Error("Refusing to run destructive tests against a hosted database.");
if (!url) throw new Error("DATABASE_URL is not set (use the local Postgres).");

const db = getDb();
const run = randomUUID().slice(0, 8);
const shop = { id: "" };
const other = { id: "" };

const MAP: ColumnMap = {
  date: "Date",
  direction: "Type",
  description: "Description",
  reference: "Reference No.",
  amount: "Amount",
  name: "Name",
  dateOrder: "ymd",
  amountStyle: "auto",
};
const HEADER = "Date,Type,Description,Reference No.,Amount,Name";
const FILE_A = `${HEADER}
2026-12-18 14:14,Received,msg SUN-0043,1${run.replace(/\D/g, "0").padEnd(12, "1")},1250.00,Ana D.
2026-12-18 15:00,Sent,Meralco,2000000000001,2000.00,Meralco
2026-12-18 16:00,Received,no ref,,300.00,Ben`;
// Overlaps FILE_A by one line (the 300.00) and adds one new payment.
const FILE_B = `${HEADER}
2026-12-18 16:00,Received,no ref,,300.00,Ben
2026-12-19 09:00,Received,msg SUN-0044,3000000000003,800.00,Carla`;

async function prepare(text: string): Promise<{ result: NormalizeResult; sha: string; headers: string[] }> {
  const table = readStatement(text);
  assert.ok(table);
  const out = await normalizeStatement({ table, map: MAP, accountKey: "gcash" });
  assert.ok(out.ok);
  return { result: out, sha: await sha256Hex(text), headers: table.headers };
}

async function save(tenantId: string, text: string, fileName: string) {
  const { result, sha, headers } = await prepare(text);
  return saveStatementImport({ tenantId, userId: null, accountKey: "gcash", fileName, fileSha256: sha, columnMap: { headers, map: MAP }, result });
}

before(async () => {
  for (const [t, label] of [[shop, "a"], [other, "b"]] as const) {
    const [row] = await db
      .insert(tenants)
      .values({
        slug: `test-gumapay-${label}-${run}`,
        name: `GumaPay ${label}`,
        status: "active",
        subscriptionPlan: "pro_live",
        settingsJson: { payments: { receiving: { gcashNumber: "09171234417", gcashName: "Maria D." } } },
      })
      .returning();
    t.id = row!.id;
  }
});

after(async () => {
  const tid = [shop.id, other.id];
  await db.delete(gumapayTransactions).where(inArray(gumapayTransactions.tenantId, tid)).catch(() => undefined);
  await db.delete(gumapayStatementImports).where(inArray(gumapayStatementImports.tenantId, tid)).catch(() => undefined);
  await db.delete(tenants).where(inArray(tenants.id, tid)).catch(() => undefined);
});

describe("GumaPay statement import (36a)", () => {
  it("lists the shop's receiving accounts", async () => {
    const accounts = await listGumapayReceivingAccounts(shop.id);
    assert.deepEqual(accounts.map((a) => a.label), ["GCash •••• 4417 (Maria D.)"]);
  });

  it("saves incoming lines only, then refuses the same file", async () => {
    const first = await save(shop.id, FILE_A, "a.csv");
    assert.ok(first.ok);
    assert.equal(first.rowsSaved, 2);
    assert.equal(first.outgoingDropped, 1);
    const again = await save(shop.id, FILE_A, "a-again.csv");
    assert.equal(again.ok, false);
    assert.equal(await countGumapayLines(shop.id), 2);
  });

  it("an overlapping file saves only the new line", async () => {
    const second = await save(shop.id, FILE_B, "b.csv");
    assert.ok(second.ok);
    assert.equal(second.rowsSaved, 1);
    assert.equal(second.rowsDuplicate, 1);
    assert.equal(await countGumapayLines(shop.id), 3);
  });

  it("remembers the column map for the same headers", async () => {
    const map = await findSavedColumnMap(shop.id, "gcash", HEADER.split(","));
    assert.deepEqual(map, MAP);
    assert.equal(await findSavedColumnMap(shop.id, "gcash", ["Other"]), null);
    assert.equal(await findSavedColumnMap(other.id, "gcash", HEADER.split(",")), null);
  });

  it("keeps shops apart: same file in another shop is a new import; nothing leaks across", async () => {
    const theirs = await save(other.id, FILE_A, "a.csv");
    assert.ok(theirs.ok);
    assert.equal(theirs.rowsSaved, 2);
    assert.equal((await listStatementImports(shop.id)).length, 2);
    assert.equal((await listStatementImports(other.id)).length, 1);
    const [mine] = await listStatementImports(shop.id);
    const wrongShop = await deleteStatementImport({ tenantId: other.id, importId: mine!.id, userId: null });
    assert.deepEqual(wrongShop, { ok: false, reason: "not_found" });
    const refs = await findKnownInboundReferences(other.id, "gcash", ["3000000000003"]);
    assert.equal(refs.size, 0); // that reference is only in shop A's second file
  });

  it("refuses to delete an import whose lines are matched, deletes otherwise", async () => {
    const [latest] = await listStatementImports(shop.id);
    await db.update(gumapayTransactions).set({ status: "proposed" }).where(eq(gumapayTransactions.importId, latest!.id));
    assert.deepEqual(await deleteStatementImport({ tenantId: shop.id, importId: latest!.id, userId: null }), { ok: false, reason: "has_matches" });
    await db.update(gumapayTransactions).set({ status: "unmatched" }).where(eq(gumapayTransactions.importId, latest!.id));
    const deleted = await deleteStatementImport({ tenantId: shop.id, importId: latest!.id, userId: null });
    assert.deepEqual(deleted, { ok: true, linesDeleted: 1 });
    // A deleted file can be imported again.
    const reimport = await save(shop.id, FILE_B, "b.csv");
    assert.ok(reimport.ok);
  });

  it("clears sender names after 180 days", async () => {
    await db.update(gumapayTransactions).set({ createdAt: new Date(Date.now() - 181 * 86_400_000) }).where(eq(gumapayTransactions.tenantId, shop.id));
    assert.ok((await clearOldStatementNames()) >= 3);
    const rows = await db.select({ name: gumapayTransactions.counterpartyName, amount: gumapayTransactions.amount }).from(gumapayTransactions).where(eq(gumapayTransactions.tenantId, shop.id));
    assert.ok(rows.every((r) => r.name === null && r.amount));
  });
});
