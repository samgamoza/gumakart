/**
 * Parcel tracking Phase 1 — pure rules shared by the seller app, the webhook, the refresh job and the
 * public tracking page. No database or network access here, so it is unit-tested directly.
 *
 * - Couriers and labels live in ./couriers (browser-safe) and are re-exported here.
 * - Carrier scans map to seven seller-facing statuses; the carrier's own message and time are kept.
 * - The current status is recomputed from every stored scan, sorted by carrier time, so replayed and
 *   out-of-order deliveries give the same answer, and a late "in transit" can never undo "delivered".
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { ShipmentDeliveryStatus, ShipmentRegistrationState } from "../schema/index";

export {
  COURIERS,
  DELIVERY_STATUS_LABEL,
  DELIVERY_STATUS_LABEL_TL,
  REGISTRATION_LABEL,
  courierByCode,
  courierFromLabel,
  isPlausibleWaybill,
  normalizeWaybill,
  type CourierInfo,
} from "./couriers";
import { normalizeWaybill } from "./couriers";

/**
 * 17TRACK sub-status (e.g. "InTransit_Arrival") or milestone stage (e.g. "OutForDelivery") → our status.
 * Returns null for "NotFound…" (no scan yet; not an event).
 */
export function mapSeventeenTrackStatus(subStatus: string | null | undefined, stage?: string | null): ShipmentDeliveryStatus | null {
  const s = (subStatus ?? "").trim();
  if (s) {
    if (s.startsWith("NotFound")) return null;
    if (s === "InfoReceived" || s.startsWith("InfoReceived")) return "awaiting_first_scan";
    if (s.startsWith("InTransit")) return "in_transit";
    if (s.startsWith("AvailableForPickup")) return "in_transit";
    if (s.startsWith("OutForDelivery")) return "out_for_delivery";
    if (s.startsWith("DeliveryFailure")) return "failed_attempt";
    if (s.startsWith("Delivered")) return "delivered";
    if (s === "Exception_Returning" || s === "Exception_Returned") return "returned";
    if (s === "Exception_NoBody" || s === "Exception_Rejected") return "failed_attempt";
    if (s.startsWith("Exception") || s.startsWith("Expired")) return "unknown";
  }
  const g = (stage ?? "").trim();
  if (g) {
    if (g === "InfoReceived") return "awaiting_first_scan";
    if (["PickedUp", "Departure", "Arrival", "AvailableForPickup"].includes(g)) return "in_transit";
    if (g === "OutForDelivery") return "out_for_delivery";
    if (g === "Delivered") return "delivered";
    if (g === "Returned" || g === "Returning") return "returned";
  }
  return s || g ? "unknown" : null;
}

// ─── Events ──────────────────────────────────────────────────────────────────

export interface TrackingEventInput {
  occurredAt: Date;
  status: ShipmentDeliveryStatus;
  rawStatus: string | null;
  description: string;
  location: string | null;
}

/** Stable per-scan key: same carrier time + message + place = same scan, however often it's delivered. */
export function trackingEventKey(e: Pick<TrackingEventInput, "occurredAt" | "description" | "location">): string {
  return createHash("sha256")
    .update(`${e.occurredAt.toISOString()}|${e.description.trim()}|${(e.location ?? "").trim()}`)
    .digest("hex")
    .slice(0, 40);
}

const RANK: Record<ShipmentDeliveryStatus, number> = {
  unknown: 0,
  awaiting_first_scan: 1,
  in_transit: 2,
  out_for_delivery: 3,
  failed_attempt: 4,
  returned: 5,
  delivered: 6,
};

export interface DerivedShipmentStatus {
  status: ShipmentDeliveryStatus;
  /** Carrier time of the scan that set the status (null = no scans). */
  statusAt: Date | null;
  lastScanAt: Date | null;
  lastScanMessage: string | null;
  /** True once any physical scan exists (label-created / "info received" doesn't count). */
  hasFirstScan: boolean;
}

/**
 * The current status from every scan, in carrier-time order (ties: the further-along status last).
 * Rules: "delivered" stays unless a later scan says "returned"; "returned" stays once reached; a
 * label-created scan never replaces a real scan. Arrival order and duplicates don't matter.
 */
export function deriveShipmentStatus(events: Array<Pick<TrackingEventInput, "occurredAt" | "status" | "description">>): DerivedShipmentStatus {
  const sorted = [...events].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || RANK[a.status] - RANK[b.status]);
  let status: ShipmentDeliveryStatus = "awaiting_first_scan";
  let statusAt: Date | null = null;
  let hasFirstScan = false;
  for (const e of sorted) {
    if (e.status !== "awaiting_first_scan") hasFirstScan = true;
    if (status === "returned") continue;
    if (status === "delivered" && e.status !== "returned") continue;
    if (e.status === "awaiting_first_scan" && status !== "awaiting_first_scan") continue;
    status = e.status;
    statusAt = e.occurredAt;
  }
  const last = sorted[sorted.length - 1];
  return {
    status,
    statusAt,
    lastScanAt: last?.occurredAt ?? null,
    lastScanMessage: last ? last.description.slice(0, 500) : null,
    hasFirstScan,
  };
}

// ─── 17TRACK webhook ─────────────────────────────────────────────────────────

/** 17TRACK signs pushes with sha256(rawBody + "/" + securityKey), hex, in the `sign` header. */
export function verifySeventeenTrackSignature(rawBody: string, sign: string | null | undefined, key: string | null | undefined): boolean {
  if (!sign || !key) return false;
  const want = createHash("sha256").update(`${rawBody}/${key}`).digest("hex");
  const got = sign.trim().toLowerCase();
  if (got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export interface ParsedTrackingPush {
  event: "TRACKING_UPDATED" | "TRACKING_STOPPED" | string;
  number: string;
  carrier: number | null;
  events: TrackingEventInput[];
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

function eventTime(e: Json): Date | null {
  for (const v of [e.time_utc, e.time_iso]) {
    const s = str(v);
    if (!s) continue;
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

/** Events of a 17TRACK `track_info` object (webhook data.track_info or gettrackinfo accepted[].track_info). */
export function eventsFromSeventeenTrackInfo(trackInfo: unknown): TrackingEventInput[] {
  const out: TrackingEventInput[] = [];
  for (const provider of arr(obj(obj(trackInfo).tracking).providers)) {
    for (const raw of arr(obj(provider).events)) {
      const e = obj(raw);
      const occurredAt = eventTime(e);
      const description = str(e.description);
      if (!occurredAt || !description) continue;
      const subStatus = str(e.sub_status);
      const stage = str(e.stage);
      const status = mapSeventeenTrackStatus(subStatus, stage);
      if (!status) continue;
      out.push({
        occurredAt,
        status,
        rawStatus: (subStatus ?? stage ?? "").slice(0, 60) || null,
        description: description.slice(0, 500),
        location: str(e.location)?.slice(0, 200) ?? null,
      });
    }
  }
  return out;
}

/** Parses a verified webhook body. Throws on a body with no tracking number. */
export function parseSeventeenTrackPush(body: unknown): ParsedTrackingPush {
  const root = obj(body);
  const data = obj(root.data);
  const number = normalizeWaybill(str(data.number));
  if (!number) throw new Error("Push has no tracking number.");
  const carrier = typeof data.carrier === "number" ? data.carrier : Number.isFinite(Number(data.carrier)) && data.carrier !== null ? Number(data.carrier) : null;
  return {
    event: str(root.event) ?? "",
    number,
    carrier,
    events: eventsFromSeventeenTrackInfo(data.track_info),
  };
}

// ─── Exceptions ──────────────────────────────────────────────────────────────

export type ShipmentExceptionKind =
  | "registration_failed"
  | "registration_slow"
  | "no_first_scan"
  | "stale"
  | "failed_attempt"
  | "returned"
  | "courier_issue";

export interface ShipmentExceptionInput {
  registrationState: ShipmentRegistrationState;
  deliveryStatus: ShipmentDeliveryStatus;
  hasFirstScan: boolean;
  createdAt: Date;
  lastScanAt: Date | null;
  /** Pending only because this server has no tracking provider key: not the seller's problem, not flagged. */
  providerNotConfigured?: boolean;
}

export interface ShipmentException {
  kind: ShipmentExceptionKind;
  label: string;
}

const HOUR = 3_600_000;
/** No physical scan this long after the waybill was added. */
export const NO_FIRST_SCAN_AFTER_HOURS = 48;
/** No new scan this long while moving. Shown as a missing update, not a problem. */
export const STALE_AFTER_HOURS = { in_transit: 72, out_for_delivery: 36 } as const;
/** Still "setting up tracking" this long after saving (the job or the provider isn't getting through). */
export const REGISTRATION_SLOW_AFTER_HOURS = 6;

/**
 * Why a live parcel needs a look, or null. The SQL in listShipmentExceptions selects the same parcels;
 * keep the two in step (shipments.test.ts checks them against each other).
 */
export function shipmentException(s: ShipmentExceptionInput, now = new Date()): ShipmentException | null {
  if (s.registrationState === "failed") return { kind: "registration_failed", label: "Tracking not set up" };
  if (s.deliveryStatus === "failed_attempt") return { kind: "failed_attempt", label: "Delivery attempt failed" };
  if (s.deliveryStatus === "returned") return { kind: "returned", label: "Returned to sender" };
  if (s.deliveryStatus === "unknown") return { kind: "courier_issue", label: "Courier reported an issue — check the timeline" };
  if (s.deliveryStatus === "delivered" || s.registrationState === "unsupported") return null;
  if (s.registrationState === "pending") {
    if (s.providerNotConfigured) return null;
    const hours = (now.getTime() - s.createdAt.getTime()) / HOUR;
    return hours >= REGISTRATION_SLOW_AFTER_HOURS ? { kind: "registration_slow", label: "Tracking setup is taking longer than usual" } : null;
  }
  if (!s.hasFirstScan) {
    const hours = (now.getTime() - s.createdAt.getTime()) / HOUR;
    return hours >= NO_FIRST_SCAN_AFTER_HOURS ? { kind: "no_first_scan", label: `No first scan after ${Math.floor(hours / 24)} days` } : null;
  }
  const limit = s.deliveryStatus === "in_transit" || s.deliveryStatus === "out_for_delivery" ? STALE_AFTER_HOURS[s.deliveryStatus] : null;
  if (limit && s.lastScanAt) {
    const hours = (now.getTime() - s.lastScanAt.getTime()) / HOUR;
    if (hours >= limit) {
      const days = Math.max(1, Math.floor(hours / 24));
      return { kind: "stale", label: `No courier update for ${days} day${days === 1 ? "" : "s"}` };
    }
  }
  return null;
}

// ─── Buyer-facing text ───────────────────────────────────────────────────────

const PHONE_LIKE = /(\+?63|0)?[\s-]?9\d{2}[\s-]?\d{3}[\s-]?\d{4}|\b\d{7,}\b/g;
const SIGNED_BY = /\b(received|signed|accepted|claimed)\s+by[:\s]+[^,.;|]+/gi;
const RECEIVER = /\b(receiver|recipient|consignee|signatory|pinirmahan ni)[:\s]+[^,.;|]+/gi;

/**
 * Carrier messages sometimes name the person who signed or show a phone number. The public page
 * drops those parts; the seller's screen keeps the message as sent.
 */
export function publicScanText(message: string): string {
  return message
    .replace(SIGNED_BY, (m) => `${m.split(/\s+by/i)[0]} by the recipient`)
    .replace(RECEIVER, (m) => `${m.split(/[:\s]/)[0]}: (hidden)`)
    .replace(PHONE_LIKE, "•••")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const ADDRESSY = /\d|\b(street|st|ave|avenue|rd|road|brgy|barangay|blk|block|lot|purok|sitio|subd|subdivision|village|phase|unit|bldg|building|floor)\b/i;

/**
 * Carrier "location" on the public page: hubs and cities pass; anything that looks like a street address
 * (numbers, "Brgy", "Blk", "St."…) is cut to its last comma part (the city or province), or dropped.
 */
export function publicScanLocation(location: string | null | undefined): string | null {
  const loc = (location ?? "").trim();
  if (!loc) return null;
  if (!ADDRESSY.test(loc)) return loc.slice(0, 80);
  const last = loc.split(",").map((p) => p.trim()).filter(Boolean).pop() ?? "";
  return last && !ADDRESSY.test(last) ? last.slice(0, 80) : null;
}

/** A reply the seller can paste into the buyer's chat. */
export function preparedTrackingReply(input: {
  courierName: string;
  trackingNumber: string;
  status: ShipmentDeliveryStatus;
  exception: ShipmentExceptionKind | null;
  link: string;
}): string {
  const head = `${input.courierName} tracking no. ${input.trackingNumber}`;
  switch (input.exception) {
    case "failed_attempt":
      return `Hi po! Sabi ng ${input.courierName}, hindi po na-deliver ang parcel ninyo kanina. Paki-check po kung tama ang address at bukas ang phone ninyo para sa rider. ${head} · Track: ${input.link}`;
    case "returned":
      return `Hi po! Ibinabalik po ng ${input.courierName} ang parcel sa amin. Message lang po kami kung gusto ninyong ipadala ulit. ${head} · Track: ${input.link}`;
    case "courier_issue":
      return `Hi po! May update po ang ${input.courierName} tungkol sa parcel ninyo na kailangan naming i-check. Fina-follow up na po namin at babalitaan namin kayo. ${head} · Track: ${input.link}`;
    case "stale":
    case "no_first_scan":
      return `Hi po! Wala pa pong bagong update ang ${input.courierName} sa parcel ninyo. Fina-follow up na po namin. ${head} · Track: ${input.link}`;
    default:
      break;
  }
  if (input.status === "delivered") return `Hi po! Na-deliver na po ang parcel ninyo. Salamat po! ${head} · ${input.link}`;
  if (input.status === "out_for_delivery") return `Hi po! Ide-deliver na po ngayon ang parcel ninyo. Paki-ready po ang phone. ${head} · Track: ${input.link}`;
  return `Hi po! Naipadala na po ang order ninyo via ${input.courierName}. ${head} · Track: ${input.link}`;
}

/** 24 random bytes, URL-safe: the public link is unguessable and says nothing about the shop or order. */
export function newPublicTrackingToken(randomBytes: (n: number) => Uint8Array): string {
  return Buffer.from(randomBytes(24)).toString("base64url");
}
