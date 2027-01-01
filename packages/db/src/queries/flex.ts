import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../client";
import { flexDocs, flexFiles } from "../schema/index";

/**
 * GumaFlex projects saved to the Guma One account (docs/GUMAFLEX-SYNC.md). Every call is scoped
 * to one user id, taken from a checked access token by the caller: never from the request body.
 */
export const FLEX_KINDS = ["workspace", "project"] as const;
export type FlexKind = (typeof FLEX_KINDS)[number];

/** Ceilings per account. They bound storage; GumaFlex's own limits bound how much is made. */
export const FLEX_LIMITS = {
  docBytes: 400_000,
  docs: 600,
  fileBytes: 8_000_000,
  totalFileBytes: 400_000_000,
} as const;

export const isFlexKind = (value: string): value is FlexKind => (FLEX_KINDS as readonly string[]).includes(value);
/** Ids are made by the app (a UUID, or letters and digits on old browsers). */
export const isFlexId = (value: string): boolean => /^[A-Za-z0-9-]{8,64}$/.test(value);
export const isFlexHash = (value: string): boolean => /^[a-f0-9]{64}$/.test(value);
/** The app's clock, in milliseconds. A clock far in the future would win every later save. */
export const isFlexTime = (value: unknown, now = Date.now()): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= now + 24 * 3600 * 1000;

export interface FlexDocSummary {
  kind: FlexKind;
  id: string;
  updated: number;
  deleted: boolean;
}

export async function listFlexDocs(userId: string): Promise<FlexDocSummary[]> {
  const rows = await getDb()
    .select({ kind: flexDocs.kind, id: flexDocs.id, updated: flexDocs.updatedMs, deletedAt: flexDocs.deletedAt })
    .from(flexDocs)
    .where(eq(flexDocs.userId, userId));
  return rows.map((r) => ({ kind: r.kind, id: r.id, updated: r.updated, deleted: r.deletedAt !== null }));
}

export async function getFlexDoc(userId: string, kind: FlexKind, id: string): Promise<{ data: unknown; updated: number; deleted: boolean } | null> {
  const [row] = await getDb()
    .select({ data: flexDocs.data, updated: flexDocs.updatedMs, deletedAt: flexDocs.deletedAt })
    .from(flexDocs)
    .where(and(eq(flexDocs.userId, userId), eq(flexDocs.kind, kind), eq(flexDocs.id, id)))
    .limit(1);
  return row ? { data: row.data, updated: row.updated, deleted: row.deletedAt !== null } : null;
}

export type FlexSaveResult = "saved" | "stale" | "full";

/**
 * Saves a document, or marks it deleted when `data` is null. The newer copy wins: a save older
 * than what is stored changes nothing and returns "stale". "full" means the account already
 * holds the most documents it may.
 */
export async function saveFlexDoc(userId: string, kind: FlexKind, id: string, data: unknown | null, updated: number): Promise<FlexSaveResult> {
  const db = getDb();
  const [existing] = await db
    .select({ updated: flexDocs.updatedMs })
    .from(flexDocs)
    .where(and(eq(flexDocs.userId, userId), eq(flexDocs.kind, kind), eq(flexDocs.id, id)))
    .limit(1);
  if (!existing) {
    if (data === null) return "saved"; // nothing to delete
    const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(flexDocs).where(eq(flexDocs.userId, userId));
    if (count >= FLEX_LIMITS.docs) return "full";
  }
  const deletedAt = data === null ? new Date() : null;
  const saved = await db
    .insert(flexDocs)
    .values({ userId, kind, id, data: data ?? {}, updatedMs: updated, deletedAt })
    .onConflictDoUpdate({
      target: [flexDocs.userId, flexDocs.kind, flexDocs.id],
      set: { data: data ?? {}, updatedMs: updated, deletedAt, savedAt: new Date() },
      setWhere: sql`${flexDocs.updatedMs} <= ${updated}`,
    })
    .returning({ id: flexDocs.id });
  return saved.length ? "saved" : "stale";
}

export async function getFlexFile(userId: string, hash: string): Promise<{ size: number; contentType: string } | null> {
  const [row] = await getDb()
    .select({ size: flexFiles.size, contentType: flexFiles.contentType })
    .from(flexFiles)
    .where(and(eq(flexFiles.userId, userId), eq(flexFiles.hash, hash)))
    .limit(1);
  return row ?? null;
}

/** Whether the account has room for a file of this size. */
export async function flexFileFits(userId: string, size: number): Promise<boolean> {
  const [{ total }] = await getDb()
    .select({ total: sql<number>`coalesce(sum(${flexFiles.size}), 0)::bigint` })
    .from(flexFiles)
    .where(eq(flexFiles.userId, userId));
  return Number(total) + size <= FLEX_LIMITS.totalFileBytes;
}

export async function recordFlexFile(userId: string, hash: string, size: number, contentType: string): Promise<void> {
  await getDb().insert(flexFiles).values({ userId, hash, size, contentType }).onConflictDoNothing();
}

/** Where a user's file lives in the uploads bucket. Private: only /api/flex/files serves it. */
export const flexFileKey = (userId: string, hash: string): string => `flex/${userId}/${hash}`;

/** The hashes of the files the account already holds, so the app uploads each photo once. */
export async function listFlexFiles(userId: string): Promise<string[]> {
  const rows = await getDb().select({ hash: flexFiles.hash }).from(flexFiles).where(eq(flexFiles.userId, userId));
  return rows.map((r) => r.hash);
}
