import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import { getDb } from "../client";
import { orders, shipmentEvents, shipments, tenants, type ShipmentDeliveryStatus, type ShipmentRegistrationState } from "../schema/index";
import {
  courierByCode,
  deriveShipmentStatus,
  isPlausibleWaybill,
  newPublicTrackingToken,
  normalizeWaybill,
  NO_FIRST_SCAN_AFTER_HOURS,
  publicScanLocation,
  publicScanText,
  REGISTRATION_SLOW_AFTER_HOURS,
  STALE_AFTER_HOURS,
  shipmentException,
  trackingEventKey,
  type ShipmentException,
  type TrackingEventInput,
} from "../types/parcel-tracking";

/**
 * Parcel tracking Phase 1 (migration 0052). Every seller-facing read and write here takes the shop's
 * tenantId and names it in the statement. The webhook / refresh paths are marked `tenant-scope: system`.
 */

export class ShipmentError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
    this.name = "ShipmentError";
  }
}

const PROVIDER = "17track";
/** Transient registration failures back off 2, 4, 8, 16, 32 minutes; then the seller sees "failed". */
export const MAX_REGISTRATION_ATTEMPTS = 6;
/**
 * Saved while this server has no tracking provider key: the parcel stays pending (not failed, not flagged)
 * and is retried automatically once the key is set.
 */
export const PROVIDER_NOT_CONFIGURED = "Automatic tracking starts once the tracking service is connected. Share the courier's website for now.";
/** How long to wait before checking again for a key that isn't there. */
const NOT_CONFIGURED_RECHECK_MS = 6 * 3_600_000;
/** Moving parcels are refreshed every 12 h, but not forever: the provider itself stops after ~30 quiet days. */
export const REFRESH_MAX_AGE_DAYS = 45;

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export function registrationBackoffMs(attempts: number): number {
  return Math.min(32, 2 ** Math.max(1, attempts)) * 60_000;
}

export type ShipmentRow = typeof shipments.$inferSelect;

export interface SellerShipment {
  id: string;
  orderId: string | null;
  orderNumber: string | null;
  sellerReference: string | null;
  courierCode: string;
  courierName: string;
  trackingNumber: string;
  publicToken: string;
  registrationState: ShipmentRegistrationState;
  registrationError: string | null;
  deliveryStatus: ShipmentDeliveryStatus;
  statusAt: Date | null;
  lastScanAt: Date | null;
  lastScanMessage: string | null;
  courierWebsite: string | null;
  exception: ShipmentException | null;
  createdAt: Date;
}

function toSeller(row: ShipmentRow, orderNumber: string | null, now = new Date()): SellerShipment {
  return {
    id: row.id,
    orderId: row.orderId,
    orderNumber,
    sellerReference: row.sellerReference,
    courierCode: row.courierCode,
    courierName: row.courierName,
    trackingNumber: row.trackingNumber,
    publicToken: row.publicToken,
    registrationState: row.registrationState,
    registrationError: row.registrationError,
    deliveryStatus: row.deliveryStatus,
    statusAt: row.statusAt,
    lastScanAt: row.lastScanAt,
    lastScanMessage: row.lastScanMessage,
    courierWebsite: courierByCode(row.courierCode)?.website ?? null,
    exception: shipmentException(
      {
        registrationState: row.registrationState,
        deliveryStatus: row.deliveryStatus,
        hasFirstScan: row.deliveryStatus !== "awaiting_first_scan",
        createdAt: row.createdAt,
        lastScanAt: row.lastScanAt,
        providerNotConfigured: row.registrationError === PROVIDER_NOT_CONFIGURED,
      },
      now
    ),
    createdAt: row.createdAt,
  };
}

export interface SaveShipmentInput {
  tenantId: string;
  courierCode: string;
  trackingNumber: string;
  /** Attach to this order (must belong to the shop). */
  orderId?: string | null;
  deliveryId?: string | null;
  /** Standalone parcels only. */
  sellerReference?: string | null;
  createdBy?: string | null;
}

function validate(input: SaveShipmentInput): { courier: NonNullable<ReturnType<typeof courierByCode>>; waybill: string } {
  const courier = courierByCode(input.courierCode);
  if (!courier) throw new ShipmentError("Choose a courier.");
  const waybill = normalizeWaybill(input.trackingNumber);
  if (!isPlausibleWaybill(waybill)) throw new ShipmentError("Enter the waybill / tracking number (6–40 letters or numbers).");
  return { courier, waybill };
}

function newRow(input: SaveShipmentInput, courier: NonNullable<ReturnType<typeof courierByCode>>, waybill: string) {
  const automatic = courier.seventeenTrack !== null;
  return {
    tenantId: input.tenantId,
    orderId: input.orderId ?? null,
    deliveryId: input.deliveryId ?? null,
    sellerReference: input.orderId ? null : (input.sellerReference?.trim().slice(0, 120) || null),
    courierCode: courier.code,
    courierName: courier.name,
    trackingNumber: waybill,
    publicToken: newPublicTrackingToken(randomBytes),
    provider: automatic ? PROVIDER : null,
    providerCarrier: courier.seventeenTrack,
    registrationState: (automatic ? "pending" : "unsupported") as ShipmentRegistrationState,
    nextAttemptAt: automatic ? new Date() : null,
    createdBy: input.createdBy ?? null,
  };
}

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * A new parcel whose waybill is already live in this shop (one parcel carrying several orders): take over
 * the twin's registration and scans, so it shows the same status at once and isn't registered twice.
 */
async function adoptTwin(tx: Tx, row: ShipmentRow): Promise<ShipmentRow> {
  if (!row.provider) return row;
  const [twin] = await tx
    .select()
    .from(shipments)
    .where(
      and(
        eq(shipments.tenantId, row.tenantId),
        eq(shipments.courierCode, row.courierCode),
        eq(shipments.trackingNumber, row.trackingNumber),
        isNull(shipments.replacedAt),
        sql`${shipments.id} <> ${row.id}`,
        eq(shipments.registrationState, "registered")
      )
    )
    .limit(1);
  if (!twin) return row;
  await tx.execute(sql`
    insert into shipment_events (shipment_id, tenant_id, occurred_at, status, raw_status, description, location, event_key, source)
    select ${row.id}, tenant_id, occurred_at, status, raw_status, description, location, event_key, source
    from shipment_events where shipment_id = ${twin.id} and tenant_id = ${row.tenantId}
    on conflict (shipment_id, event_key) do nothing`);
  const [updated] = await tx
    .update(shipments)
    .set({
      registrationState: "registered",
      registrationError: null,
      registeredAt: twin.registeredAt ?? new Date(),
      providerCarrier: twin.providerCarrier,
      nextAttemptAt: null,
      deliveryStatus: twin.deliveryStatus,
      statusAt: twin.statusAt,
      lastScanAt: twin.lastScanAt,
      lastScanMessage: twin.lastScanMessage,
      lastCheckedAt: twin.lastCheckedAt,
      updatedAt: new Date(),
    })
    .where(and(eq(shipments.id, row.id), eq(shipments.tenantId, row.tenantId)))
    .returning();
  return updated ?? row;
}

async function insertParcel(tx: Tx, values: ReturnType<typeof newRow>, duplicateMessage = "This waybill is already saved for this order."): Promise<ShipmentRow> {
  let created: ShipmentRow | undefined;
  try {
    [created] = await tx.insert(shipments).values(values).returning();
  } catch (error) {
    if (isUniqueViolation(error)) throw new ShipmentError(duplicateMessage, 409);
    throw error;
  }
  if (!created) throw new ShipmentError("Could not save the parcel.", 500);
  return adoptTwin(tx, created);
}

/**
 * Attach a waybill to an order. Same courier + waybill as the live parcel → that parcel (no duplicate).
 * A different one → a new parcel; the old one is marked replaced, so its late carrier events are ignored.
 * The same waybill may be on several orders (one parcel, several orders from one buyer).
 */
export async function saveOrderShipment(input: SaveShipmentInput & { orderId: string }): Promise<{ shipment: ShipmentRow; created: boolean; replacedId: string | null }> {
  const { courier, waybill } = validate(input);
  const db = getDb();
  return db.transaction(async (tx) => {
    const [order] = await tx.select({ id: orders.id }).from(orders).where(and(eq(orders.id, input.orderId), eq(orders.tenantId, input.tenantId))).limit(1);
    if (!order) throw new ShipmentError("Order not found.", 404);
    await tx.execute(sql`select id from ${orders} where id = ${input.orderId} and tenant_id = ${input.tenantId} for update`);
    const [live] = await tx
      .select()
      .from(shipments)
      .where(and(eq(shipments.tenantId, input.tenantId), eq(shipments.orderId, input.orderId), isNull(shipments.replacedAt)))
      .orderBy(desc(shipments.createdAt))
      .limit(1);
    if (live && live.courierCode === courier.code && live.trackingNumber === waybill) {
      if (input.deliveryId && !live.deliveryId) {
        await tx.update(shipments).set({ deliveryId: input.deliveryId, updatedAt: new Date() }).where(and(eq(shipments.id, live.id), eq(shipments.tenantId, input.tenantId)));
      }
      return { shipment: live, created: false, replacedId: null };
    }
    if (live) await retire(tx, input.tenantId, live);
    const created = await insertParcel(tx, newRow(input, courier, waybill));
    if (live) await tx.update(shipments).set({ replacedById: created.id }).where(and(eq(shipments.id, live.id), eq(shipments.tenantId, input.tenantId)));
    return { shipment: created, created: true, replacedId: live?.id ?? null };
  });
}

async function retire(tx: Tx, tenantId: string, row: ShipmentRow): Promise<void> {
  await tx
    .update(shipments)
    .set({ replacedAt: new Date(), stopPending: row.registrationState === "registered" && row.provider === PROVIDER, nextAttemptAt: null, updatedAt: new Date() })
    .where(and(eq(shipments.id, row.id), eq(shipments.tenantId, tenantId)));
}

/** A parcel for a sale closed outside Guma One checkout (no order, no storefront needed). */
export async function createStandaloneShipment(input: SaveShipmentInput): Promise<{ shipment: ShipmentRow; created: boolean }> {
  const { courier, waybill } = validate(input);
  const db = getDb();
  const [existing] = await db
    .select()
    .from(shipments)
    .where(and(eq(shipments.tenantId, input.tenantId), eq(shipments.courierCode, courier.code), eq(shipments.trackingNumber, waybill), isNull(shipments.replacedAt)))
    .limit(1);
  if (existing) return { shipment: existing, created: false };
  try {
    const created = await db.transaction((tx) => insertParcel(tx, newRow({ ...input, orderId: null, deliveryId: null }, courier, waybill), "This waybill is already saved."));
    return { shipment: created, created: true };
  } catch (error) {
    if (!(error instanceof ShipmentError) || error.status !== 409) throw error;
  }
  // Lost a race with an identical save: return the winner.
  const [winner] = await db
    .select()
    .from(shipments)
    .where(and(eq(shipments.tenantId, input.tenantId), eq(shipments.courierCode, courier.code), eq(shipments.trackingNumber, waybill), isNull(shipments.replacedAt)))
    .limit(1);
  if (!winner) throw new ShipmentError("Could not save the parcel.", 500);
  return { shipment: winner, created: false };
}

/** Fix the courier / waybill of a standalone parcel: a new parcel replaces it (same rules as orders). */
export async function correctStandaloneShipment(input: SaveShipmentInput & { shipmentId: string }): Promise<{ shipment: ShipmentRow; replacedId: string | null }> {
  const { courier, waybill } = validate(input);
  const db = getDb();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from ${shipments} where id = ${input.shipmentId} and tenant_id = ${input.tenantId} for update`);
    const [row] = await tx
      .select()
      .from(shipments)
      .where(and(eq(shipments.id, input.shipmentId), eq(shipments.tenantId, input.tenantId)))
      .limit(1);
    if (!row || row.replacedAt) throw new ShipmentError("Parcel not found.", 404);
    if (row.orderId) throw new ShipmentError("Change this parcel from its order.", 400);
    const reference = input.sellerReference === undefined ? row.sellerReference : input.sellerReference?.trim().slice(0, 120) || null;
    if (row.courierCode === courier.code && row.trackingNumber === waybill) {
      if (reference !== row.sellerReference) {
        await tx.update(shipments).set({ sellerReference: reference, updatedAt: new Date() }).where(and(eq(shipments.id, row.id), eq(shipments.tenantId, input.tenantId)));
      }
      return { shipment: { ...row, sellerReference: reference }, replacedId: null };
    }
    await retire(tx, input.tenantId, row);
    const created = await insertParcel(tx, newRow({ ...input, orderId: null, deliveryId: null, sellerReference: reference }, courier, waybill), "That waybill is already saved as another parcel.");
    await tx.update(shipments).set({ replacedById: created.id }).where(and(eq(shipments.id, row.id), eq(shipments.tenantId, input.tenantId)));
    return { shipment: created, replacedId: row.id };
  });
}

/** Retry a failed registration. Same row (same token), so nothing is duplicated. */
export async function retryShipmentRegistration(tenantId: string, shipmentId: string): Promise<ShipmentRow> {
  const db = getDb();
  const [row] = await db
    .update(shipments)
    .set({ registrationState: "pending", registrationError: null, registrationAttempts: 0, nextAttemptAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(shipments.id, shipmentId),
        eq(shipments.tenantId, tenantId),
        isNull(shipments.replacedAt),
        inArray(shipments.registrationState, ["failed", "pending"])
      )
    )
    .returning();
  if (!row) {
    const [exists] = await db.select({ state: shipments.registrationState }).from(shipments).where(and(eq(shipments.id, shipmentId), eq(shipments.tenantId, tenantId))).limit(1);
    if (!exists) throw new ShipmentError("Parcel not found.", 404);
    throw new ShipmentError(exists.state === "registered" ? "Tracking is already on." : "This courier has no automatic tracking.");
  }
  return row;
}

// ─── Seller reads ────────────────────────────────────────────────────────────

async function orderNumbers(tenantId: string, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const db = getDb();
  const rows = await db.select({ id: orders.id, n: orders.orderNumber }).from(orders).where(and(eq(orders.tenantId, tenantId), inArray(orders.id, ids)));
  return new Map(rows.map((r) => [r.id, r.n]));
}

export async function listShipmentsForTenant(tenantId: string, opts: { exceptionsOnly?: boolean; limit?: number } = {}): Promise<SellerShipment[]> {
  if (opts.exceptionsOnly) return listShipmentExceptions(tenantId);
  const db = getDb();
  const rows = await db
    .select()
    .from(shipments)
    .where(and(eq(shipments.tenantId, tenantId), isNull(shipments.replacedAt)))
    .orderBy(desc(shipments.createdAt))
    .limit(Math.min(opts.limit ?? 200, 500));
  const numbers = await orderNumbers(tenantId, [...new Set(rows.map((r) => r.orderId).filter((x): x is string => Boolean(x)))]);
  const now = new Date();
  const list = rows.map((r) => toSeller(r, r.orderId ? numbers.get(r.orderId) ?? null : null, now));
  return list;
}

export interface SellerShipmentEvent {
  occurredAt: Date;
  status: ShipmentDeliveryStatus;
  rawStatus: string | null;
  description: string;
  location: string | null;
}

export async function getShipmentForTenant(tenantId: string, shipmentId: string): Promise<(SellerShipment & { events: SellerShipmentEvent[] }) | null> {
  const db = getDb();
  const [row] = await db.select().from(shipments).where(and(eq(shipments.id, shipmentId), eq(shipments.tenantId, tenantId))).limit(1);
  if (!row) return null;
  const events = await db
    .select({ occurredAt: shipmentEvents.occurredAt, status: shipmentEvents.status, rawStatus: shipmentEvents.rawStatus, description: shipmentEvents.description, location: shipmentEvents.location })
    .from(shipmentEvents)
    .where(and(eq(shipmentEvents.shipmentId, row.id), eq(shipmentEvents.tenantId, tenantId)))
    .orderBy(desc(shipmentEvents.occurredAt));
  const numbers = row.orderId ? await orderNumbers(tenantId, [row.orderId]) : new Map<string, string>();
  return { ...toSeller(row, row.orderId ? numbers.get(row.orderId) ?? null : null), events };
}

/** The live parcel per order, for the Orders screen. */
export async function shipmentsForOrders(tenantId: string, orderIds: string[]): Promise<Map<string, SellerShipment>> {
  const out = new Map<string, SellerShipment>();
  if (orderIds.length === 0) return out;
  const db = getDb();
  let rows: ShipmentRow[];
  try {
    rows = await db
      .select()
      .from(shipments)
      .where(and(eq(shipments.tenantId, tenantId), inArray(shipments.orderId, orderIds), isNull(shipments.replacedAt)))
      .orderBy(desc(shipments.createdAt));
  } catch (error) {
    // Keep the Orders screen working if this code is deployed before migration 0052.
    console.error("[shipments] could not read parcels", error instanceof Error ? error.message : error);
    return out;
  }
  const now = new Date();
  for (const r of rows) if (r.orderId && !out.has(r.orderId)) out.set(r.orderId, toSeller(r, null, now));
  return out;
}

// ─── Provider side (cron / webhook) ──────────────────────────────────────────

export async function listRegistrationQueue(limit = 40, now = new Date()): Promise<ShipmentRow[]> {
  const db = getDb();
  return db
    .select()
    .from(shipments)
    .where(and(eq(shipments.registrationState, "pending"), isNull(shipments.replacedAt), lte(shipments.nextAttemptAt, now)))
    .orderBy(asc(shipments.nextAttemptAt))
    .limit(limit);
}

export async function recordRegistrationOutcome(params: {
  id: string;
  tenantId: string;
  /** not_configured: no provider key on this server: stays pending, rechecked later, not counted as a try. */
  result: "registered" | "failed" | "retry" | "not_configured";
  error?: string | null;
  carrier?: number | null;
  attempts: number;
}): Promise<void> {
  const db = getDb();
  const now = new Date();
  if (params.result === "not_configured") {
    await db
      .update(shipments)
      .set({ registrationError: PROVIDER_NOT_CONFIGURED, nextAttemptAt: new Date(now.getTime() + NOT_CONFIGURED_RECHECK_MS), updatedAt: now })
      .where(and(eq(shipments.id, params.id), eq(shipments.tenantId, params.tenantId), eq(shipments.registrationState, "pending")));
    return;
  }
  const attempts = params.attempts + 1;
  const giveUp = params.result === "retry" && attempts >= MAX_REGISTRATION_ATTEMPTS;
  const set =
    params.result === "registered"
      ? { registrationState: "registered" as const, registrationError: null, registeredAt: now, nextAttemptAt: null, registrationAttempts: attempts, ...(params.carrier ? { providerCarrier: params.carrier } : {}) }
      : params.result === "failed" || giveUp
        ? { registrationState: "failed" as const, registrationError: (params.error ?? "Tracking could not be set up.").slice(0, 300), nextAttemptAt: null, registrationAttempts: attempts }
        : { registrationError: (params.error ?? null)?.slice(0, 300) ?? null, nextAttemptAt: new Date(now.getTime() + registrationBackoffMs(attempts)), registrationAttempts: attempts };
  await db
    .update(shipments)
    .set({ ...set, updatedAt: now })
    .where(and(eq(shipments.id, params.id), eq(shipments.tenantId, params.tenantId), eq(shipments.registrationState, "pending")));
}

/**
 * Store carrier scans for a waybill and recompute each live parcel's status from all of its scans.
 * Duplicates are dropped by (shipment, event_key); a replaced parcel never matches, so late events for
 * an old waybill can't touch its replacement. Returns how many parcels matched and how many scans were new.
 */
export async function applyTrackingEvents(params: {
  number: string;
  carrier: number | null;
  events: TrackingEventInput[];
  source: "webhook" | "refresh" | "fixture";
}): Promise<{ matched: number; inserted: number }> {
  const db = getDb();
  const number = normalizeWaybill(params.number);
  // tenant-scope: system — carrier events are keyed by waybill; each matched parcel is updated under its own tenant below.
  const live = await db
    .select({ id: shipments.id, tenantId: shipments.tenantId })
    .from(shipments)
    .where(
      and(
        eq(shipments.trackingNumber, number),
        isNull(shipments.replacedAt),
        eq(shipments.provider, PROVIDER),
        params.carrier ? or(eq(shipments.providerCarrier, params.carrier), isNull(shipments.providerCarrier)) : undefined
      )
    );
  let inserted = 0;
  const now = new Date();
  for (const s of live) {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select id from ${shipments} where id = ${s.id} and tenant_id = ${s.tenantId} for update`);
      if (params.events.length) {
        const rows = await tx
          .insert(shipmentEvents)
          .values(
            params.events.map((e) => ({
              shipmentId: s.id,
              tenantId: s.tenantId,
              occurredAt: e.occurredAt,
              status: e.status,
              rawStatus: e.rawStatus,
              description: e.description.slice(0, 500),
              location: e.location?.slice(0, 200) ?? null,
              eventKey: trackingEventKey(e),
              source: params.source,
            }))
          )
          .onConflictDoNothing()
          .returning({ id: shipmentEvents.id });
        inserted += rows.length;
      }
      const all = await tx
        .select({ occurredAt: shipmentEvents.occurredAt, status: shipmentEvents.status, description: shipmentEvents.description })
        .from(shipmentEvents)
        .where(and(eq(shipmentEvents.shipmentId, s.id), eq(shipmentEvents.tenantId, s.tenantId)));
      const d = deriveShipmentStatus(all);
      await tx
        .update(shipments)
        .set({
          deliveryStatus: d.status,
          statusAt: d.statusAt,
          lastScanAt: d.lastScanAt,
          lastScanMessage: d.lastScanMessage,
          lastCheckedAt: now,
          // A push means the provider is tracking it.
          registrationState: sql`case when ${shipments.registrationState} = 'pending' then 'registered' else ${shipments.registrationState} end`,
          registeredAt: sql`coalesce(${shipments.registeredAt}, ${now.toISOString()}::timestamptz)`,
          updatedAt: now,
        })
        .where(and(eq(shipments.id, s.id), eq(shipments.tenantId, s.tenantId)));
    });
  }
  return { matched: live.length, inserted };
}

/** Registered, still moving, not checked for 12 h: the refresh job asks the provider directly. */
export async function listShipmentsToRefresh(limit = 40, now = new Date()): Promise<ShipmentRow[]> {
  const db = getDb();
  const cutoff = new Date(now.getTime() - 12 * 3_600_000);
  return db
    .select()
    .from(shipments)
    .where(
      and(
        eq(shipments.registrationState, "registered"),
        isNull(shipments.replacedAt),
        notInArray(shipments.deliveryStatus, ["delivered", "returned"]),
        or(isNull(shipments.lastCheckedAt), lte(shipments.lastCheckedAt, cutoff)),
        sql`coalesce(${shipments.lastScanAt}, ${shipments.createdAt}) > ${new Date(now.getTime() - REFRESH_MAX_AGE_DAYS * 86_400_000).toISOString()}::timestamptz`
      )
    )
    .orderBy(sql`${shipments.lastCheckedAt} asc nulls first`)
    .limit(limit);
}

export async function markShipmentsChecked(ids: string[], now = new Date()): Promise<void> {
  if (ids.length === 0) return;
  const db = getDb();
  // tenant-scope: system — refresh job bookkeeping on rows it just listed.
  await db.update(shipments).set({ lastCheckedAt: now }).where(inArray(shipments.id, ids));
}

export async function listStopPending(limit = 40): Promise<ShipmentRow[]> {
  const db = getDb();
  return db.select().from(shipments).where(eq(shipments.stopPending, true)).limit(limit);
}

export async function clearStopPending(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = getDb();
  // tenant-scope: system — provider stop-tracking bookkeeping on rows it just listed.
  await db.update(shipments).set({ stopPending: false }).where(inArray(shipments.id, ids));
}

/**
 * Once the provider key exists: parcels saved without it (pending, or failed by older code with the same
 * message) go back in the queue now. Returns how many.
 */
export async function requeueNotConfiguredRegistrations(now = new Date()): Promise<number> {
  const db = getDb();
  // tenant-scope: system — one-off catch-up across shops after the provider key is set.
  const rows = await db
    .update(shipments)
    .set({ registrationState: "pending", registrationError: null, nextAttemptAt: now, registrationAttempts: 0, updatedAt: now })
    .where(
      and(
        isNull(shipments.replacedAt),
        inArray(shipments.registrationState, ["pending", "failed"]),
        or(eq(shipments.registrationError, PROVIDER_NOT_CONFIGURED), sql`${shipments.registrationError} like 'Automatic tracking isn''t set up on this server yet%'`)
      )
    )
    .returning({ id: shipments.id });
  return rows.length;
}

/**
 * Of these waybills, the ones a live parcel (any shop) still tracks with the provider. A replaced number
 * that's still live elsewhere must not be stopped, or that parcel would stop updating.
 */
export async function liveTrackedWaybills(items: Array<{ trackingNumber: string; providerCarrier: number | null }>): Promise<Set<string>> {
  if (items.length === 0) return new Set();
  const db = getDb();
  // tenant-scope: system — provider-level check across shops; returns only waybill keys.
  const rows = await db
    .select({ n: shipments.trackingNumber, c: shipments.providerCarrier })
    .from(shipments)
    .where(and(isNull(shipments.replacedAt), eq(shipments.provider, PROVIDER), inArray(shipments.trackingNumber, [...new Set(items.map((i) => i.trackingNumber))])));
  return new Set(rows.map((r) => `${r.n}|${r.c ?? ""}`));
}

/** Newest scan received by webhook (for the job's run history: a long gap means pushes aren't arriving). */
export async function lastWebhookScanAt(): Promise<Date | null> {
  const db = getDb();
  // tenant-scope: system — a single timestamp for monitoring.
  const [row] = await db.select({ at: sql<Date | null>`max(${shipmentEvents.receivedAt})` }).from(shipmentEvents).where(eq(shipmentEvents.source, "webhook"));
  return row?.at ? new Date(row.at) : null;
}

/**
 * Needs attention, selected in SQL over all of the shop's live parcels (not just the newest page), with the
 * same rules as shipmentException. Up to 500, newest first.
 */
export async function listShipmentExceptions(tenantId: string, now = new Date()): Promise<SellerShipment[]> {
  const db = getDb();
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
  const rows = await db
    .select()
    .from(shipments)
    .where(
      and(
        eq(shipments.tenantId, tenantId),
        isNull(shipments.replacedAt),
        or(
          eq(shipments.registrationState, "failed"),
          inArray(shipments.deliveryStatus, ["failed_attempt", "returned", "unknown"]),
          and(
            eq(shipments.registrationState, "pending"),
            lte(shipments.createdAt, hoursAgo(REGISTRATION_SLOW_AFTER_HOURS)),
            or(isNull(shipments.registrationError), sql`${shipments.registrationError} <> ${PROVIDER_NOT_CONFIGURED}`)
          ),
          and(eq(shipments.registrationState, "registered"), eq(shipments.deliveryStatus, "awaiting_first_scan"), lte(shipments.createdAt, hoursAgo(NO_FIRST_SCAN_AFTER_HOURS))),
          and(eq(shipments.registrationState, "registered"), eq(shipments.deliveryStatus, "in_transit"), lte(shipments.lastScanAt, hoursAgo(STALE_AFTER_HOURS.in_transit))),
          and(eq(shipments.registrationState, "registered"), eq(shipments.deliveryStatus, "out_for_delivery"), lte(shipments.lastScanAt, hoursAgo(STALE_AFTER_HOURS.out_for_delivery)))
        )
      )
    )
    .orderBy(desc(shipments.createdAt))
    .limit(500);
  const numbers = await orderNumbers(tenantId, [...new Set(rows.map((r) => r.orderId).filter((x): x is string => Boolean(x)))]);
  return rows.map((r) => toSeller(r, r.orderId ? numbers.get(r.orderId) ?? null : null, now)).filter((s) => s.exception);
}

// ─── Public tracking page ────────────────────────────────────────────────────

export interface PublicShipmentView {
  shopName: string;
  courierName: string;
  courierWebsite: string | null;
  trackingNumber: string;
  automatic: boolean;
  /** True while the provider hasn't accepted the waybill yet. */
  trackingPending: boolean;
  /** Automatic tracking couldn't be set up for this waybill. */
  trackingFailed: boolean;
  status: ShipmentDeliveryStatus;
  lastScanAt: Date | null;
  events: Array<{ occurredAt: Date; status: ShipmentDeliveryStatus; text: string; location: string | null }>;
  /** This link was replaced by a corrected waybill. */
  replaced: boolean;
}

/**
 * What the buyer's tracking link shows. Never the buyer's address or phone, the order, or the seller's
 * reference; carrier messages go through publicScanText.
 */
export async function getPublicShipmentByToken(token: string): Promise<PublicShipmentView | null> {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  const db = getDb();
  const [row] = await db
    .select({ s: shipments, shopName: tenants.name, tenantStatus: tenants.status })
    .from(shipments)
    .innerJoin(tenants, eq(tenants.id, shipments.tenantId))
    .where(eq(shipments.publicToken, token))
    .limit(1);
  if (!row || row.tenantStatus !== "active") return null;
  const s = row.s;
  // A corrected waybill: follow to the live parcel so old links keep working.
  if (s.replacedAt && s.replacedById) {
    const [next] = await db.select({ token: shipments.publicToken }).from(shipments).where(and(eq(shipments.id, s.replacedById), eq(shipments.tenantId, s.tenantId))).limit(1);
    if (next && next.token !== token) {
      const view = await getPublicShipmentByToken(next.token);
      return view ? { ...view, replaced: true } : null;
    }
  }
  const events = await db
    .select({ occurredAt: shipmentEvents.occurredAt, status: shipmentEvents.status, description: shipmentEvents.description, location: shipmentEvents.location })
    .from(shipmentEvents)
    .where(and(eq(shipmentEvents.shipmentId, s.id), eq(shipmentEvents.tenantId, s.tenantId)))
    .orderBy(desc(shipmentEvents.occurredAt))
    .limit(100);
  return {
    shopName: row.shopName,
    courierName: s.courierName,
    courierWebsite: courierByCode(s.courierCode)?.website ?? null,
    trackingNumber: s.trackingNumber,
    automatic: s.registrationState !== "unsupported",
    trackingPending: s.registrationState === "pending",
    trackingFailed: s.registrationState === "failed",
    status: s.deliveryStatus,
    lastScanAt: s.lastScanAt,
    events: events.map((e) => ({ occurredAt: e.occurredAt, status: e.status, text: publicScanText(e.description), location: (() => {
      const loc = publicScanLocation(e.location);
      return loc ? publicScanText(loc) : null;
    })() })),
    replaced: false,
  };
}
