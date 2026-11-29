import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import {
  COURIERS,
  courierFromLabel,
  deriveShipmentStatus,
  mapSeventeenTrackStatus,
  newPublicTrackingToken,
  normalizeWaybill,
  parseSeventeenTrackPush,
  preparedTrackingReply,
  publicScanLocation,
  publicScanText,
  shipmentException,
  trackingEventKey,
  verifySeventeenTrackSignature,
  type TrackingEventInput,
} from "./parcel-tracking";

const at = (iso: string) => new Date(iso);
function ev(iso: string, status: TrackingEventInput["status"], description: string = status): TrackingEventInput {
  return { occurredAt: at(iso), status, rawStatus: null, description, location: null };
}

/** A TRACKING_UPDATED push in the shape of 17TRACK v2.4's webhook docs. */
export function samplePush(events: Array<{ t: string; sub: string; stage?: string; d: string; loc?: string }>, number = "JT 0012 3456 7890") {
  return {
    event: "TRACKING_UPDATED",
    data: {
      number,
      carrier: 100240,
      tag: "",
      track_info: {
        latest_status: { status: "InTransit", sub_status: "InTransit_Other" },
        tracking: {
          providers_hash: 1,
          providers: [
            {
              provider: { key: 100240, name: "J&T Express (PH)" },
              events: events.map((e) => ({ time_iso: e.t, time_utc: Number.isNaN(Date.parse(e.t)) ? e.t : new Date(e.t).toISOString(), description: e.d, location: e.loc ?? null, stage: e.stage ?? null, sub_status: e.sub })),
            },
          ],
        },
      },
    },
  };
}

describe("couriers", () => {
  it("every automatic courier has a 17TRACK key and a website", () => {
    for (const c of COURIERS.filter((c) => c.code !== "other")) {
      assert.ok(c.seventeenTrack && c.seventeenTrack > 0, c.code);
      assert.ok(c.website?.startsWith("http"), c.code);
    }
    assert.equal(new Set(COURIERS.map((c) => c.code)).size, COURIERS.length);
  });
  it("finds couriers by older labels", () => {
    assert.equal(courierFromLabel("LBC")?.code, "lbc");
    assert.equal(courierFromLabel("J&T Express")?.code, "jnt_ph");
    assert.equal(courierFromLabel("Other courier")?.code, "other");
    assert.equal(courierFromLabel("Pigeon"), null);
  });
  it("normalizeWaybill", () => assert.equal(normalizeWaybill(" jt-0012 3456 "), "JT00123456"));
});

describe("17TRACK status mapping", () => {
  it("maps sub-statuses and stages", () => {
    assert.equal(mapSeventeenTrackStatus("NotFound_Other"), null);
    assert.equal(mapSeventeenTrackStatus("InfoReceived"), "awaiting_first_scan");
    assert.equal(mapSeventeenTrackStatus("InTransit_Arrival"), "in_transit");
    assert.equal(mapSeventeenTrackStatus("OutForDelivery_Other"), "out_for_delivery");
    assert.equal(mapSeventeenTrackStatus("DeliveryFailure_InvalidAddress"), "failed_attempt");
    assert.equal(mapSeventeenTrackStatus("Delivered_Other"), "delivered");
    assert.equal(mapSeventeenTrackStatus("Exception_Returned"), "returned");
    assert.equal(mapSeventeenTrackStatus("Exception_Returning"), "returned");
    assert.equal(mapSeventeenTrackStatus("Exception_Lost"), "unknown");
    assert.equal(mapSeventeenTrackStatus(null, "OutForDelivery"), "out_for_delivery");
    assert.equal(mapSeventeenTrackStatus(null, "PickedUp"), "in_transit");
    assert.equal(mapSeventeenTrackStatus(null, null), null);
  });
});

describe("deriveShipmentStatus", () => {
  const pickup = ev("2026-11-20T09:00:00Z", "in_transit", "Picked up");
  const ofd = ev("2026-11-22T01:00:00Z", "out_for_delivery", "Out for delivery");
  const delivered = ev("2026-11-22T06:00:00Z", "delivered", "Delivered");

  it("no scans → awaiting first scan", () => {
    const d = deriveShipmentStatus([]);
    assert.equal(d.status, "awaiting_first_scan");
    assert.equal(d.hasFirstScan, false);
    assert.equal(d.lastScanAt, null);
  });

  it("label created only → still awaiting, no first scan", () => {
    const d = deriveShipmentStatus([ev("2026-11-19T10:00:00Z", "awaiting_first_scan", "Order created")]);
    assert.equal(d.status, "awaiting_first_scan");
    assert.equal(d.hasFirstScan, false);
  });

  it("arrival order doesn't matter", () => {
    const inOrder = deriveShipmentStatus([pickup, ofd, delivered]);
    const shuffled = deriveShipmentStatus([delivered, pickup, ofd]);
    assert.deepEqual(shuffled, inOrder);
    assert.equal(inOrder.status, "delivered");
    assert.equal(inOrder.statusAt?.toISOString(), delivered.occurredAt.toISOString());
  });

  it("replayed events give the same result", () => {
    assert.deepEqual(deriveShipmentStatus([pickup, ofd, delivered, delivered, pickup, ofd]), deriveShipmentStatus([pickup, ofd, delivered]));
  });

  it("a late in-transit scan (older carrier time) never overwrites delivered", () => {
    const late = ev("2026-11-21T12:00:00Z", "in_transit", "Arrived at hub");
    assert.equal(deriveShipmentStatus([pickup, delivered, late]).status, "delivered");
  });

  it("an in-transit scan with a newer time than delivered still doesn't undo delivered", () => {
    const after = ev("2026-11-23T00:00:00Z", "in_transit", "Hub info");
    const d = deriveShipmentStatus([pickup, delivered, after]);
    assert.equal(d.status, "delivered");
    assert.equal(d.lastScanMessage, "Hub info", "the newest scan still shows as the last update");
  });

  it("failed attempt then delivered → delivered; returned is final", () => {
    const failed = ev("2026-11-22T03:00:00Z", "failed_attempt");
    assert.equal(deriveShipmentStatus([pickup, ofd, failed, delivered]).status, "delivered");
    const returned = ev("2026-11-25T00:00:00Z", "returned");
    const moving = ev("2026-11-26T00:00:00Z", "in_transit", "Return trip");
    assert.equal(deriveShipmentStatus([pickup, failed, returned, moving]).status, "returned");
  });

  it("same-time tie: the further-along status wins", () => {
    const a = ev("2026-11-22T06:00:00Z", "out_for_delivery");
    const b = ev("2026-11-22T06:00:00Z", "delivered");
    assert.equal(deriveShipmentStatus([b, a]).status, "delivered");
  });
});

describe("17TRACK webhook", () => {
  it("verifies sha256(body + '/' + key) in constant time", () => {
    const body = JSON.stringify(samplePush([]));
    const key = "test-key";
    const sign = createHash("sha256").update(`${body}/${key}`).digest("hex");
    assert.equal(verifySeventeenTrackSignature(body, sign, key), true);
    assert.equal(verifySeventeenTrackSignature(body, sign.toUpperCase(), key), true);
    assert.equal(verifySeventeenTrackSignature(body + " ", sign, key), false, "any change to the raw body fails");
    assert.equal(verifySeventeenTrackSignature(body, sign, "other"), false);
    assert.equal(verifySeventeenTrackSignature(body, null, key), false);
    assert.equal(verifySeventeenTrackSignature(body, sign, ""), false);
  });

  it("parses number, carrier and events; skips NotFound and broken events", () => {
    const p = parseSeventeenTrackPush(
      samplePush([
        { t: "2026-11-20T17:00:00+08:00", sub: "InTransit_PickedUp", d: "Picked up by rider", loc: "Quezon City" },
        { t: "2026-11-22T09:00:00+08:00", sub: "OutForDelivery_Other", d: "Out for delivery" },
        { t: "2026-11-22T14:00:00+08:00", sub: "Delivered_Other", d: "Delivered, received by JUAN DELA CRUZ" },
        { t: "not a date", sub: "InTransit_Other", d: "Broken" },
        { t: "2026-11-19T10:00:00+08:00", sub: "NotFound_Other", d: "Not found" },
      ])
    );
    assert.equal(p.event, "TRACKING_UPDATED");
    assert.equal(p.number, "JT001234567890");
    assert.equal(p.carrier, 100240);
    assert.equal(p.events.length, 3);
    assert.equal(p.events[0]!.location, "Quezon City");
    assert.equal(p.events[0]!.occurredAt.toISOString(), "2026-11-20T09:00:00.000Z");
    assert.equal(deriveShipmentStatus(p.events).status, "delivered");
  });

  it("event keys are stable across deliveries and differ per scan", () => {
    const a = parseSeventeenTrackPush(samplePush([{ t: "2026-11-20T17:00:00+08:00", sub: "InTransit_PickedUp", d: "Picked up" }])).events[0]!;
    const b = parseSeventeenTrackPush(samplePush([{ t: "2026-11-20T17:00:00+08:00", sub: "InTransit_PickedUp", d: "Picked up" }])).events[0]!;
    assert.equal(trackingEventKey(a), trackingEventKey(b));
    assert.notEqual(trackingEventKey(a), trackingEventKey({ ...a, description: "Arrived" }));
  });

  it("TRACKING_STOPPED has no events", () => {
    const p = parseSeventeenTrackPush({ event: "TRACKING_STOPPED", data: { number: "123456789", carrier: 100264, tag: "" } });
    assert.equal(p.event, "TRACKING_STOPPED");
    assert.deepEqual(p.events, []);
  });

  it("rejects a body with no number", () => {
    assert.throws(() => parseSeventeenTrackPush({ event: "TRACKING_UPDATED", data: {} }));
  });
});

describe("exceptions", () => {
  const now = at("2026-11-29T00:00:00Z");
  const base = { registrationState: "registered" as const, deliveryStatus: "in_transit" as const, hasFirstScan: true, createdAt: at("2026-11-20T00:00:00Z"), lastScanAt: at("2026-11-28T12:00:00Z") };

  it("moving with a recent scan → none", () => assert.equal(shipmentException(base, now), null));
  it("stale is a missing update, not a problem", () => {
    const e = shipmentException({ ...base, lastScanAt: at("2026-11-24T00:00:00Z") }, now);
    assert.equal(e?.kind, "stale");
    assert.match(e!.label, /No courier update for 5 days/);
    assert.doesNotMatch(e!.label, /lost|problem|delay/i);
  });
  it("no first scan after 48 h (only once tracking is on)", () => {
    assert.equal(shipmentException({ ...base, hasFirstScan: false, lastScanAt: null, createdAt: at("2026-11-26T00:00:00Z") }, now)?.kind, "no_first_scan");
    assert.equal(shipmentException({ ...base, hasFirstScan: false, lastScanAt: null, createdAt: at("2026-11-28T12:00:00Z") }, now), null);
    // Still pending 9 days later is a setup problem, not a missing first scan.
    assert.equal(shipmentException({ ...base, registrationState: "pending", hasFirstScan: false, lastScanAt: null }, now)?.kind, "registration_slow");
  });
  it("courier-reported issues (lost, damaged, delayed…) are flagged", () => {
    assert.equal(shipmentException({ ...base, deliveryStatus: "unknown" }, now)?.kind, "courier_issue");
  });
  it("pending: not flagged while the provider isn't connected; flagged when setup is slow", () => {
    const pending = { ...base, registrationState: "pending" as const, hasFirstScan: false, lastScanAt: null, createdAt: at("2026-11-28T00:00:00Z") };
    assert.equal(shipmentException({ ...pending, providerNotConfigured: true }, now), null);
    assert.equal(shipmentException(pending, now)?.kind, "registration_slow");
    assert.equal(shipmentException({ ...pending, createdAt: at("2026-11-28T22:00:00Z") }, now), null, "under 6 h");
  });
  it("failed attempt, returned, registration failed; delivered and unsupported never flagged", () => {
    assert.equal(shipmentException({ ...base, deliveryStatus: "failed_attempt" }, now)?.kind, "failed_attempt");
    assert.equal(shipmentException({ ...base, deliveryStatus: "returned" }, now)?.kind, "returned");
    assert.equal(shipmentException({ ...base, registrationState: "failed" }, now)?.kind, "registration_failed");
    assert.equal(shipmentException({ ...base, deliveryStatus: "delivered", lastScanAt: at("2026-10-01T00:00:00Z") }, now), null);
    assert.equal(shipmentException({ ...base, registrationState: "unsupported", hasFirstScan: false, lastScanAt: null }, now), null);
  });
});

describe("public text and replies", () => {
  it("hides signer names and phone numbers", () => {
    assert.equal(publicScanText("Delivered, received by JUAN DELA CRUZ"), "Delivered, received by the recipient");
    assert.equal(publicScanText("Rider 09171234567 is on the way"), "Rider ••• is on the way");
    assert.equal(publicScanText("Consignee: Maria Santos, Pasig"), "Consignee: (hidden), Pasig");
    assert.equal(publicScanText("Arrived at Pasig hub"), "Arrived at Pasig hub");
  });
  it("public location keeps hubs and cities, drops street-level detail", () => {
    assert.equal(publicScanLocation("Manila Hub"), "Manila Hub");
    assert.equal(publicScanLocation("Quezon City"), "Quezon City");
    assert.equal(publicScanLocation("Blk 5 Lot 3, Brgy San Isidro, Antipolo"), "Antipolo");
    assert.equal(publicScanLocation("12 Mabini St., Pasig"), "Pasig");
    assert.equal(publicScanLocation("Unit 4B Tower 2"), null);
    assert.equal(publicScanLocation(null), null);
  });
  it("prepared reply carries courier, number and link", () => {
    const r = preparedTrackingReply({ courierName: "J&T Express", trackingNumber: "JT1", status: "failed_attempt", exception: "failed_attempt", link: "https://kart.guma.one/t/x" });
    assert.match(r, /J&T Express/);
    assert.match(r, /JT1/);
    assert.match(r, /kart\.guma\.one\/t\/x/);
  });
  it("tokens are long, URL-safe and unique", () => {
    const a = newPublicTrackingToken(randomBytes);
    assert.match(a, /^[A-Za-z0-9_-]{32}$/);
    assert.notEqual(a, newPublicTrackingToken(randomBytes));
  });
});
