import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../client";
import { autoDispatchAttempts, deliveries } from "../schema/index";

/**
 * GUMA OS auto-dispatch (migration 0057). A delivery order that is ready (paid, or COD
 * confirmed) gets a rider booked by itself, BayanGo first and the other courier apps as
 * backups; a BayanGo booking that no rider takes is cancelled and moved to a backup once.
 * The booking itself (quotes, couriers, recording) lives in the seller console's dispatch code.
 */

/** Tries per order before the seller is asked to book by hand. */
export const AUTO_DISPATCH_MAX_TRIES = 3;
/** Wait between tries for the same order. */
export const AUTO_DISPATCH_RETRY_MS = 5 * 60_000;
/** How long a BayanGo booking may wait for a rider before a backup courier is tried. */
export const BAYANGO_NO_RIDER_MS = 10 * 60_000;

export interface AutoDispatchCandidate {
  tenantId: string;
  tenantName: string;
  orderId: string;
  orderNumber: string;
  tries: number;
}

/**
 * Delivery orders that are ready for a rider and have none: open, paid or COD due, not handed to
 * a courier yet, no live booking (cancelled ones don't count), placed in the last 48 hours, the
 * shop's "book riders automatically" switch not turned off, fewer than AUTO_DISPATCH_MAX_TRIES
 * tries and none in the last AUTO_DISPATCH_RETRY_MS. COD orders that still need the seller's
 * call are filtered by the booking code (bookingBlockedReason), which knows that rule.
 */
export async function listAutoDispatchCandidates(opts: { now?: Date; limit?: number } = {}): Promise<AutoDispatchCandidate[]> {
  const now = opts.now ?? new Date();
  const retryBefore = new Date(now.getTime() - AUTO_DISPATCH_RETRY_MS).toISOString();
  const placedAfter = new Date(now.getTime() - 48 * 3_600_000).toISOString();
  // tenant-scope: system — cron over every shop; rows carry their tenant id.
  const rows = (await getDb().execute(sql`
    select o.tenant_id, t.name as tenant_name, o.id as order_id, o.order_number,
           (select count(*)::int from auto_dispatch_attempts a where a.order_id = o.id and a.kind = 'book') as tries
    from orders o
    join tenants t on t.id = o.tenant_id and t.status = 'active'
    where coalesce(o.delivery_type, 'delivery') = 'delivery'
      and o.voided_at is null
      and coalesce(o.order_state::text, 'open') = 'open'
      and o.payment_state::text in ('paid', 'cod_due')
      and coalesce(o.fulfillment_state::text, 'unfulfilled') in ('unfulfilled', 'ready')
      and o.created_at > ${placedAfter}::timestamptz
      and coalesce(t.settings_json -> 'delivery' ->> 'autoDispatch', 'true') <> 'false'
      and not exists (
        select 1 from deliveries d where d.order_id = o.id and coalesce(d.status, '') not ilike 'cancel%'
      )
      and (select count(*) from auto_dispatch_attempts a where a.order_id = o.id and a.kind = 'book') < ${AUTO_DISPATCH_MAX_TRIES}
      and not exists (
        select 1 from auto_dispatch_attempts a where a.order_id = o.id and a.created_at > ${retryBefore}::timestamptz
      )
    order by o.created_at
    limit ${opts.limit ?? 20}
  `)) as unknown as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    tenantId: String(r.tenant_id),
    tenantName: String(r.tenant_name),
    orderId: String(r.order_id),
    orderNumber: String(r.order_number),
    tries: Number(r.tries ?? 0),
  }));
}

export interface StalledBayanGoBooking {
  tenantId: string;
  tenantName: string;
  orderId: string;
  orderNumber: string;
  deliveryId: string;
  providerOrderId: string;
}

/**
 * BayanGo bookings still waiting for a rider after BAYANGO_NO_RIDER_MS (status pending, no rider
 * named), on an open order that hasn't been failed over before. These move to a backup courier.
 */
export async function listStalledBayanGoBookings(opts: { now?: Date; limit?: number } = {}): Promise<StalledBayanGoBooking[]> {
  const now = opts.now ?? new Date();
  const bookedBefore = new Date(now.getTime() - BAYANGO_NO_RIDER_MS).toISOString();
  // tenant-scope: system — cron over every shop; rows carry their tenant id.
  const rows = (await getDb().execute(sql`
    select o.tenant_id, t.name as tenant_name, o.id as order_id, o.order_number, d.id as delivery_id, d.provider_order_id
    from deliveries d
    join orders o on o.id = d.order_id
    join tenants t on t.id = o.tenant_id and t.status = 'active'
    where d.provider = 'bayango'
      and lower(coalesce(d.status, 'pending')) = 'pending'
      and d.driver_name is null
      and d.provider_order_id is not null
      and d.booked_at is not null and d.booked_at <= ${bookedBefore}::timestamptz
      and o.voided_at is null and coalesce(o.order_state::text, 'open') = 'open'
      and coalesce(t.settings_json -> 'delivery' ->> 'autoDispatch', 'true') <> 'false'
      and not exists (select 1 from auto_dispatch_attempts a where a.order_id = o.id and a.kind = 'failover')
    order by d.booked_at
    limit ${opts.limit ?? 20}
  `)) as unknown as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    tenantId: String(r.tenant_id),
    tenantName: String(r.tenant_name),
    orderId: String(r.order_id),
    orderNumber: String(r.order_number),
    deliveryId: String(r.delivery_id),
    providerOrderId: String(r.provider_order_id),
  }));
}

export async function recordAutoDispatchAttempt(input: {
  tenantId: string;
  orderId: string;
  kind: "book" | "failover";
  outcome: "booked" | "failed" | "skipped";
  provider?: string | null;
  error?: string | null;
}): Promise<void> {
  await getDb().insert(autoDispatchAttempts).values({
    tenantId: input.tenantId,
    orderId: input.orderId,
    kind: input.kind,
    outcome: input.outcome,
    provider: input.provider ?? null,
    error: input.error?.slice(0, 500) ?? null,
  });
}

/** Mark a booking as cancelled by GumaKart (e.g. no BayanGo rider took it), so the order can be booked again. */
export async function markDeliveryCancelled(deliveryId: string, status = "cancelled_no_rider"): Promise<void> {
  await getDb().update(deliveries).set({ status }).where(and(eq(deliveries.id, deliveryId), sql`coalesce(${deliveries.status}, '') not ilike 'cancel%'`));
}
