import {
  AUTO_DISPATCH_MAX_TRIES,
  createDeliveryBooking,
  listAutoDispatchCandidates,
  listStalledBayanGoBookings,
  markDeliveryCancelled,
  recordAutoDispatchAttempt,
  recordDeliveryQuote,
  applyCourierFulfillmentUpdate,
} from "@gumakart/db";
import {
  BayanGoAdapter,
  createDeliveryProviders,
  createLogger,
  dispatch,
  type DeliveryPolicy,
  type DeliveryProviderId,
  type DispatchResult,
} from "@gumakart/services";
import { BookingError, PROVIDER_LABELS, prepareBooking } from "@/lib/delivery-booking";
import { notifySeller } from "@/lib/social-automation";
import { AUTO_COURIERS, autoPolicy } from "@/lib/auto-dispatch-policy";

export { AUTO_COURIERS, autoPolicy };

const log = createLogger("auto-dispatch");

/**
 * GUMA OS auto-dispatch: GumaKart books the rider so the seller doesn't have to.
 *
 *  1. A delivery order becomes ready (paid, or COD confirmed): BayanGo is tried first, then the
 *     other courier apps the shop allows (Lalamove, Grab), best quote first. Own rider is never
 *     picked automatically: that stays the seller's choice from the order screen.
 *  2. A BayanGo booking still has no rider after 10 minutes: it is cancelled and the order goes to
 *     the next courier, once.
 *  3. Nothing could be booked after 3 tries (or the order can't be booked, e.g. no pickup address):
 *     the seller gets one alert to book from the order.
 *
 * Dormant until a courier is connected: with no BayanGo / Lalamove / Grab keys nothing is tried
 * or recorded, so shops on own riders see no change.
 */

/** Quote, book and record one rider for an order: the same path as the seller's "Book delivery". */
export async function bookOrderRider(
  tenantId: string,
  tenantName: string,
  orderId: string,
  policyFor?: (p: DeliveryPolicy) => DeliveryPolicy,
  opts: { auto?: boolean } = {}
): Promise<DispatchResult & { provider: DeliveryProviderId }> {
  const prepared = await prepareBooking(tenantId, tenantName, orderId);
  // Never send a courier to the buyer's own address standing in for the shop's.
  if (opts.auto && !prepared.pickupAddressSet) {
    throw new BookingError("Add your store pickup address in Settings → Delivery so riders know where to pick up.", 400);
  }
  const policy = policyFor ? policyFor(prepared.policy) : prepared.policy;
  if (!policy.allow?.length || createDeliveryProviders(policy).length === 0) {
    throw new BookingError("No courier app is connected for this shop yet.", 503);
  }
  const result = await dispatch(prepared.input, policy);
  const provider = result.booking.provider;
  const quoteRowId = await recordDeliveryQuote({
    tenantId,
    orderId: prepared.order.orderId,
    provider,
    quoteId: result.quote.quoteRef,
    fee: result.quote.fee.toFixed(2),
    etaMinutes: result.quote.etaMinutes,
    expiresAt: result.quote.expiresAt ? new Date(result.quote.expiresAt) : undefined,
    rawResponseJson: { meta: result.quote.meta, failedOver: result.failedOver },
  });
  await createDeliveryBooking({
    orderId: prepared.order.orderId,
    quoteId: quoteRowId,
    provider,
    providerOrderId: result.booking.providerOrderId,
    status: result.booking.status,
    trackingUrl: result.booking.trackingUrl,
  });
  return { ...result, provider };
}

/** True when at least one courier app (not own rider) is connected, so auto-dispatch has something to try. */
export function autoDispatchAvailable(): boolean {
  return createDeliveryProviders({ allow: AUTO_COURIERS }).length > 0;
}

export interface AutoDispatchRunResult {
  dormant: boolean;
  candidates: number;
  booked: number;
  skipped: number;
  failed: number;
  failedOver: number;
}

export async function runAutoDispatch(opts: { now?: Date; deadlineMs?: number } = {}): Promise<AutoDispatchRunResult> {
  const out: AutoDispatchRunResult = { dormant: false, candidates: 0, booked: 0, skipped: 0, failed: 0, failedOver: 0 };
  if (!autoDispatchAvailable()) return { ...out, dormant: true };
  const deadline = Date.now() + (opts.deadlineMs ?? 30_000);

  // 1. BayanGo bookings with no rider yet → cancel and move to a backup courier (once).
  for (const s of await listStalledBayanGoBookings({ now: opts.now })) {
    if (Date.now() > deadline) return out;
    try {
      await new BayanGoAdapter().cancel(s.providerOrderId).catch((error) => {
        log.warn("BayanGo cancel failed; moving on", { orderId: s.orderId, error: error instanceof Error ? error.message : String(error) });
      });
      await markDeliveryCancelled(s.deliveryId);
      await applyCourierFulfillmentUpdate(s.orderId, "booking_cancelled", "No BayanGo rider took this order; trying the next courier");
      const r = await bookOrderRider(s.tenantId, s.tenantName, s.orderId, (p) => autoPolicy(p, ["bayango"]), { auto: true });
      await recordAutoDispatchAttempt({ tenantId: s.tenantId, orderId: s.orderId, kind: "failover", outcome: "booked", provider: r.provider });
      out.failedOver += 1;
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failover failed.";
      await recordAutoDispatchAttempt({ tenantId: s.tenantId, orderId: s.orderId, kind: "failover", outcome: "failed", provider: null, error: msg });
      await notifySeller(s.tenantId, {
        title: `Book a rider for ${s.orderNumber}`,
        body: "No BayanGo rider took this order and no backup courier was available. Book or assign one from the order.",
        url: "/orders?tab=to_ship",
        tag: `dispatch-${s.orderId}`,
      });
      out.failed += 1;
    }
  }

  // 2. Ready orders with no rider → book one, BayanGo first.
  const candidates = await listAutoDispatchCandidates({ now: opts.now });
  out.candidates = candidates.length;
  for (const c of candidates) {
    if (Date.now() > deadline) break;
    try {
      const r = await bookOrderRider(c.tenantId, c.tenantName, c.orderId, (p) => autoPolicy(p), { auto: true });
      await recordAutoDispatchAttempt({ tenantId: c.tenantId, orderId: c.orderId, kind: "book", outcome: "booked", provider: r.provider });
      out.booked += 1;
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Booking failed.";
      // The order can't be booked as it stands (COD not confirmed, no pickup address, no address…):
      // a skip, not a courier failure. Still counts toward the tries so it isn't retried forever.
      const outcome = error instanceof BookingError ? "skipped" : "failed";
      await recordAutoDispatchAttempt({ tenantId: c.tenantId, orderId: c.orderId, kind: "book", outcome, provider: null, error: msg });
      if (outcome === "skipped") out.skipped += 1;
      else out.failed += 1;
      if (c.tries + 1 >= AUTO_DISPATCH_MAX_TRIES) {
        await notifySeller(c.tenantId, {
          title: `Book a rider for ${c.orderNumber}`,
          body: `GumaKart couldn't book a rider automatically (${msg.slice(0, 80)}). Book or assign one from the order.`,
          url: "/orders?tab=to_ship",
          tag: `dispatch-${c.orderId}`,
        });
      }
    }
  }
  return out;
}

export { PROVIDER_LABELS };
