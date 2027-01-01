/**
 * GumaFlex project store (local Postgres only). See docs/GUMAFLEX-SYNC.md.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { inArray } from "drizzle-orm";
import { closeDb, getDb } from "./client";
import { flexFileFits, getFlexDoc, getFlexFile, listFlexDocs, listFlexFiles, recordFlexFile, saveFlexDoc, FLEX_LIMITS } from "./queries/flex";
import { flexDocs, users } from "./schema/index";

describe("GumaFlex project store", () => {
  let nena = "", liza = "";

  before(async () => {
    const rows = await getDb().insert(users).values([{}, {}]).returning({ id: users.id });
    [nena, liza] = rows.map((r) => r.id);
  });

  after(async () => {
    await getDb().delete(users).where(inArray(users.id, [nena, liza])); // cascades to flex_docs and flex_files
    await closeDb();
  });

  it("saves a document and gives it back", async () => {
    assert.equal(await saveFlexDoc(nena, "project", "project-0001", { kit: { posts: ["Bili na!"] } }, 1000), "saved");
    assert.deepEqual(await getFlexDoc(nena, "project", "project-0001"), { data: { kit: { posts: ["Bili na!"] } }, updated: 1000, deleted: false });
    assert.deepEqual(await listFlexDocs(nena), [{ kind: "project", id: "project-0001", updated: 1000, deleted: false }]);
  });

  it("keeps the newer copy: an older save changes nothing", async () => {
    assert.equal(await saveFlexDoc(nena, "project", "project-0001", { kit: { posts: ["newer"] } }, 2000), "saved");
    assert.equal(await saveFlexDoc(nena, "project", "project-0001", { kit: { posts: ["older"] } }, 1500), "stale");
    assert.deepEqual((await getFlexDoc(nena, "project", "project-0001"))?.data, { kit: { posts: ["newer"] } });
  });

  it("never shows one user's documents to another", async () => {
    assert.equal(await getFlexDoc(liza, "project", "project-0001"), null);
    assert.deepEqual(await listFlexDocs(liza), []);
    assert.equal(await saveFlexDoc(liza, "project", "project-0001", { mine: true }, 5000), "saved");
    assert.deepEqual((await getFlexDoc(nena, "project", "project-0001"))?.data, { kit: { posts: ["newer"] } });
  });

  it("keeps a marker for a deleted document, and a later save brings it back", async () => {
    assert.equal(await saveFlexDoc(nena, "project", "project-0001", null, 3000), "saved");
    assert.deepEqual(await getFlexDoc(nena, "project", "project-0001"), { data: {}, updated: 3000, deleted: true });
    assert.equal(await saveFlexDoc(nena, "project", "project-0001", { back: true }, 2500), "stale");
    assert.equal(await saveFlexDoc(nena, "project", "project-0001", { back: true }, 4000), "saved");
    assert.equal((await getFlexDoc(nena, "project", "project-0001"))?.deleted, false);
  });

  it("deleting something the account never had leaves no row", async () => {
    assert.equal(await saveFlexDoc(nena, "workspace", "never-saved-1", null, 3000), "saved");
    assert.equal(await getFlexDoc(nena, "workspace", "never-saved-1"), null);
  });

  it("stops at the most documents an account may hold", async () => {
    const have = (await listFlexDocs(liza)).length;
    const filler = Array.from({ length: FLEX_LIMITS.docs - have }, (_, i) => ({ userId: liza, kind: "project" as const, id: `filler-${String(i).padStart(5, "0")}`, data: {}, updatedMs: 1 }));
    await getDb().insert(flexDocs).values(filler);
    assert.equal(await saveFlexDoc(liza, "project", "one-too-many", { x: 1 }, 10), "full");
    assert.equal(await saveFlexDoc(liza, "project", "filler-00000", { x: 1 }, 10), "saved"); // changing one it has is fine
  });

  it("records each file once per user and counts their size", async () => {
    const hash = "a".repeat(64);
    await recordFlexFile(nena, hash, 1000, "image/jpeg");
    await recordFlexFile(nena, hash, 1000, "image/jpeg");
    assert.deepEqual(await listFlexFiles(nena), [hash]);
    assert.deepEqual(await getFlexFile(nena, hash), { size: 1000, contentType: "image/jpeg" });
    assert.equal(await getFlexFile(liza, hash), null);
    assert.equal(await flexFileFits(nena, FLEX_LIMITS.totalFileBytes - 1000), true);
    assert.equal(await flexFileFits(nena, FLEX_LIMITS.totalFileBytes - 999), false);
  });
});
