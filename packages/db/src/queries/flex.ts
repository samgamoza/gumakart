import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "../client";
import { flexDocs, flexFiles, productImages, productVariants, products, tenants, users } from "../schema/index";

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

// ─── The seller's own Guma Kart shop, read by GumaFlex ───────────────────────

export const FLEX_SHOP_PRODUCTS = 200;

export interface FlexShop {
  tenantId: string;
  slug: string;
  name: string;
  products: Array<{ id: string; slug: string; title: string; price: string; hasOptions: boolean; imageUrl: string | null }>;
}

/**
 * The shop of a signed-in seller (owner or staff) with its products that are on sale, newest
 * first. null for anyone without a shop, or whose shop is not active. Read only.
 */
export async function getFlexShop(userId: string): Promise<FlexShop | null> {
  const db = getDb();
  const [row] = await db
    .select({ tenantId: tenants.id, slug: tenants.slug, name: tenants.name, status: tenants.status, role: users.role })
    .from(users)
    .innerJoin(tenants, eq(users.tenantId, tenants.id))
    .where(eq(users.id, userId))
    .limit(1);
  if (!row || row.status !== "active" || (row.role !== "seller_owner" && row.role !== "seller_staff")) return null;

  const list = await db
    .select({ id: products.id, slug: products.slug, title: products.title, price: products.basePrice, optionsJson: products.optionsJson })
    .from(products)
    .where(and(eq(products.tenantId, row.tenantId), eq(products.status, "active")))
    .orderBy(desc(products.isMain), desc(products.createdAt), asc(products.id))
    .limit(FLEX_SHOP_PRODUCTS);
  const images = await flexProductImages(list.map((p) => p.id));
  return {
    tenantId: row.tenantId,
    slug: row.slug,
    name: row.name,
    products: list.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      price: p.price,
      hasOptions: Array.isArray(p.optionsJson) && p.optionsJson.length > 0,
      imageUrl: images.get(p.id) ?? null,
    })),
  };
}

/** One photo per product: the first active variant's, else the first in its gallery. */
async function flexProductImages(ids: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (!ids.length) return found;
  const db = getDb();
  const fromVariants = await db
    .select({ productId: productVariants.productId, url: productVariants.imageUrl })
    .from(productVariants)
    .where(and(inArray(productVariants.productId, ids), eq(productVariants.active, true)))
    .orderBy(asc(productVariants.position), asc(productVariants.id));
  for (const v of fromVariants) if (v.url && !found.has(v.productId)) found.set(v.productId, v.url);
  const gallery = await db
    .select({ productId: productImages.productId, url: productImages.url })
    .from(productImages)
    .where(inArray(productImages.productId, ids))
    .orderBy(asc(productImages.sortOrder), asc(productImages.id));
  for (const g of gallery) if (g.url && !found.has(g.productId)) found.set(g.productId, g.url);
  return found;
}

/** Where one of the seller's own products keeps its photo, or null. Scoped to the seller's shop. */
export async function getFlexProductImage(userId: string, productId: string): Promise<{ tenantId: string; imageUrl: string } | null> {
  const db = getDb();
  const [row] = await db
    .select({ tenantId: tenants.id, status: tenants.status, role: users.role, productId: products.id })
    .from(users)
    .innerJoin(tenants, eq(users.tenantId, tenants.id))
    .innerJoin(products, and(eq(products.tenantId, tenants.id), eq(products.id, productId), eq(products.status, "active")))
    .where(eq(users.id, userId))
    .limit(1);
  if (!row || row.status !== "active" || (row.role !== "seller_owner" && row.role !== "seller_staff")) return null;
  const imageUrl = (await flexProductImages([row.productId])).get(row.productId);
  return imageUrl ? { tenantId: row.tenantId, imageUrl } : null;
}
