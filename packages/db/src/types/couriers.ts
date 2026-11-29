/**
 * Parcel couriers and status labels (no Node imports, so the seller app's browser code can use it).
 * 17TRACK carrier keys checked against https://res.17track.net/asset/carrier/info/apicarrier.all.json
 * on 2026-11-29.
 */
import type { ShipmentDeliveryStatus, ShipmentRegistrationState } from "../schema/index";

export interface CourierInfo {
  code: string;
  name: string;
  /** 17TRACK carrier key; null = no automatic tracking (seller shares the number and website). */
  seventeenTrack: number | null;
  /** The courier's own website (from 17TRACK's carrier list); buyers paste the waybill there. */
  website: string | null;
  /** Labels older screens saved in deliveries.courier_name. */
  aliases?: string[];
}

export const COURIERS: CourierInfo[] = [
  { code: "jnt_ph", name: "J&T Express", seventeenTrack: 100240, website: "https://www.jtexpress.ph/", aliases: ["J&T", "JNT"] },
  { code: "lbc", name: "LBC Express", seventeenTrack: 100264, website: "https://www.lbcexpress.com/", aliases: ["LBC"] },
  { code: "flash_ph", name: "Flash Express", seventeenTrack: 100480, website: "https://www.flashexpress.ph/" },
  { code: "ninjavan_ph", name: "Ninja Van", seventeenTrack: 100126, website: "https://www.ninjavan.co/en-ph" },
  { code: "spx_ph", name: "SPX Express", seventeenTrack: 100519, website: "https://spx.ph/", aliases: ["Shopee Express"] },
  { code: "2go", name: "2GO", seventeenTrack: 100354, website: "http://supplychain.2go.com.ph/" },
  { code: "gogo", name: "GoGo Xpress", seventeenTrack: 100421, website: "https://app.gogoxpress.com/track" },
  { code: "jrs", name: "JRS Express", seventeenTrack: 101509, website: "https://www.jrs-express.com/" },
  { code: "entrego", name: "Entrego", seventeenTrack: 100822, website: "https://entrego.com.ph/" },
  { code: "xde", name: "XDE Logistics", seventeenTrack: 100835, website: "https://www.xde.com.ph/" },
  { code: "phlpost", name: "PHLPost", seventeenTrack: 16071, website: "https://www.phlpost.gov.ph/", aliases: ["Philippine Post"] },
  { code: "other", name: "Other courier", seventeenTrack: null, website: null },
];

export function courierByCode(code: string | null | undefined): CourierInfo | null {
  return COURIERS.find((c) => c.code === code) ?? null;
}

/** Finds a courier by its code, name or an older label ("LBC", "J&T Express"). */
export function courierFromLabel(label: string | null | undefined): CourierInfo | null {
  const l = (label ?? "").trim().toLowerCase();
  if (!l) return null;
  return (
    COURIERS.find((c) => c.code === l || c.name.toLowerCase() === l || (c.aliases ?? []).some((a) => a.toLowerCase() === l)) ?? null
  );
}

/** Waybills are saved without spaces or dashes, in capitals (same rule as Phase 24). */
export function normalizeWaybill(raw: string | null | undefined): string {
  return (raw ?? "").replace(/[\s-]+/g, "").toUpperCase();
}

export function isPlausibleWaybill(waybill: string): boolean {
  return /^[A-Z0-9]{6,40}$/.test(waybill);
}

export const DELIVERY_STATUS_LABEL: Record<ShipmentDeliveryStatus, string> = {
  awaiting_first_scan: "Waiting for first scan",
  in_transit: "In transit",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  failed_attempt: "Delivery attempt failed",
  returned: "Returned to sender",
  unknown: "Update from courier",
};

export const DELIVERY_STATUS_LABEL_TL: Record<ShipmentDeliveryStatus, string> = {
  awaiting_first_scan: "Hinihintay ang unang scan",
  in_transit: "Nasa biyahe",
  out_for_delivery: "Ide-deliver na ngayon",
  delivered: "Na-deliver na",
  failed_attempt: "Hindi na-deliver (susubukan ulit)",
  returned: "Ibinabalik sa seller",
  unknown: "May update mula sa courier",
};

export const REGISTRATION_LABEL: Record<ShipmentRegistrationState, string> = {
  pending: "Setting up tracking…",
  registered: "Tracking on",
  failed: "Tracking not set up",
  unsupported: "No automatic tracking for this courier",
};

