/**
 * Parcel tracking Phase 1 — server glue between shipments (db) and 17TRACK (services).
 *
 * - registerShipments(): register pending waybills (seller saves try at once; the cron retries with backoff).
 * - runTrackingJobs(): every 5 minutes: catch-up after the key is set, registration queue, a 12-hourly
 *   refresh of moving parcels (webhooks are the main path; this catches missed pushes), and stop-tracking
 *   for replaced waybills that no live parcel still uses.
 * - Without SEVENTEEN_TRACK_API_KEY nothing is sent anywhere: parcels stay "Setting up tracking…" (not
 *   failed, not in Needs attention), and are registered automatically once the key is set.
 */
import {
  applyTrackingEvents,
  clearStopPending,
  eventsFromSeventeenTrackInfo,
  lastWebhookScanAt,
  listRegistrationQueue,
  listShipmentsToRefresh,
  listStopPending,
  liveTrackedWaybills,
  markShipmentsChecked,
  recordRegistrationOutcome,
  requeueNotConfiguredRegistrations,
  type ShipmentRow,
} from "@gumakart/db";
import { SeventeenTrackError, getTrackInfo, registerTrackingNumbers, retrackNumbers, seventeenTrackKey, stopTracking } from "@gumakart/services";

export function storefrontBase(): string {
  return (process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "http://localhost:3010").replace(/\/$/, "");
}

export function publicTrackingUrl(token: string): string {
  return `${storefrontBase()}/t/${token}`;
}

/** Register a batch of pending parcels; records each outcome. Never throws. */
export async function registerShipments(rows: ShipmentRow[]): Promise<{ registered: number; failed: number; retry: number; notConfigured: number }> {
  const tally = { registered: 0, failed: 0, retry: 0, notConfigured: 0 };
  const pending = rows.filter((r) => r.registrationState === "pending" && r.providerCarrier && !r.replacedAt);
  if (pending.length === 0) return tally;
  const key = seventeenTrackKey();
  if (!key) {
    for (const r of pending) {
      await recordRegistrationOutcome({ id: r.id, tenantId: r.tenantId, result: "not_configured", attempts: r.registrationAttempts });
      tally.notConfigured++;
    }
    return tally;
  }
  try {
    const outcomes = await registerTrackingNumbers(
      pending.map((r) => ({ number: r.trackingNumber, carrier: r.providerCarrier ?? undefined })),
      { key }
    );
    const already: Array<{ number: string; carrier?: number }> = [];
    for (const r of pending) {
      const o = outcomes.find((x) => x.number.replace(/\s+/g, "").toUpperCase() === r.trackingNumber);
      const result = o?.result ?? "retry";
      await recordRegistrationOutcome({ id: r.id, tenantId: r.tenantId, result, error: o?.error ?? (o ? null : "No answer for this number; will retry."), carrier: o?.carrier, attempts: r.registrationAttempts });
      tally[result]++;
      if (o?.alreadyRegistered) already.push({ number: r.trackingNumber, carrier: r.providerCarrier ?? undefined });
    }
    // A number the provider already had may have been stopped (an earlier correction, or 30 quiet days).
    if (already.length) await retrackNumbers(already, { key }).catch((error) => console.warn("[tracking] retrack failed", error instanceof Error ? error.message : error));
  } catch (error) {
    const retryable = error instanceof SeventeenTrackError ? error.retryable : true;
    const message = error instanceof Error ? error.message : "Tracking service error.";
    console.warn("[tracking] register failed", message);
    for (const r of pending) {
      await recordRegistrationOutcome({ id: r.id, tenantId: r.tenantId, result: retryable ? "retry" : "failed", error: message, attempts: r.registrationAttempts });
      tally[retryable ? "retry" : "failed"]++;
    }
  }
  return tally;
}

async function refreshMovingParcels(key: string): Promise<{ refreshed: number; events: number }> {
  const rows = await listShipmentsToRefresh(40);
  if (rows.length === 0) return { refreshed: 0, events: 0 };
  let events = 0;
  try {
    const infos = await getTrackInfo(rows.map((r) => ({ number: r.trackingNumber, carrier: r.providerCarrier ?? undefined })), { key });
    for (const info of infos) {
      const result = await applyTrackingEvents({ number: info.number, carrier: info.carrier, events: eventsFromSeventeenTrackInfo(info.trackInfo), source: "refresh" });
      events += result.inserted;
    }
  } catch (error) {
    console.error("[tracking] refresh failed", error instanceof Error ? error.message : error);
  }
  // Checked either way, so one bad batch can't make the job retry the same rows every 5 minutes.
  await markShipmentsChecked(rows.map((r) => r.id));
  return { refreshed: rows.length, events };
}

async function stopReplaced(key: string | null): Promise<{ stopped: number; keptLive: number }> {
  const rows = await listStopPending(40);
  if (rows.length === 0) return { stopped: 0, keptLive: 0 };
  // Never stop a number another live parcel (any shop) still tracks.
  const live = await liveTrackedWaybills(rows);
  const keep = rows.filter((r) => live.has(`${r.trackingNumber}|${r.providerCarrier ?? ""}`));
  const toStop = rows.filter((r) => !keep.includes(r));
  if (keep.length) await clearStopPending(keep.map((r) => r.id));
  if (!key || toStop.length === 0) {
    if (toStop.length) await clearStopPending(toStop.map((r) => r.id));
    return { stopped: 0, keptLive: keep.length };
  }
  try {
    const done = new Set(await stopTracking(toStop.map((r) => ({ number: r.trackingNumber, carrier: r.providerCarrier ?? undefined })), { key }));
    const ids = toStop.filter((r) => done.has(r.trackingNumber)).map((r) => r.id);
    await clearStopPending(ids);
    return { stopped: ids.length, keptLive: keep.length };
  } catch (error) {
    console.error("[tracking] stoptrack failed", error instanceof Error ? error.message : error);
    return { stopped: 0, keptLive: keep.length };
  }
}

export async function runTrackingJobs(): Promise<Record<string, number>> {
  const key = seventeenTrackKey();
  const requeued = key ? await requeueNotConfiguredRegistrations() : 0;
  const queue = await listRegistrationQueue(40);
  const reg = await registerShipments(queue);
  const refresh = key ? await refreshMovingParcels(key) : { refreshed: 0, events: 0 };
  const stop = await stopReplaced(key);
  // In the cron run history: minutes since the last webhook scan (-1 = none yet). A growing number while
  // parcels are moving means pushes aren't arriving (wrong webhook URL or key).
  const last = await lastWebhookScanAt().catch(() => null);
  const lastWebhookMinutesAgo = last ? Math.round((Date.now() - last.getTime()) / 60_000) : -1;
  return { configured: key ? 1 : 0, requeued, ...reg, ...refresh, ...stop, lastWebhookMinutesAgo };
}
