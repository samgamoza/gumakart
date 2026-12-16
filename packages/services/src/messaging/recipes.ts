/**
 * Automatic SMS recipes (plan Phase 4). Pure text builders — no I/O — so the
 * wording is unit-tested and the same everywhere (checkout, outbox consumer,
 * timed scans).
 *
 * Rules:
 *  - Every buyer text starts with the shop's name (buyers don't know "Guma").
 *  - Taglish, short, ASCII only ("P" not "₱"): one non-ASCII character makes the
 *    whole SMS UCS-2 (70 chars per segment instead of 160) and doubles the cost.
 *  - Marketing texts (abandoned checkout, unpaid reminder) get the signed
 *    "Stop reminders" link added by withOptOutFooter() at send time.
 */

export type BuyerRecipe =
  | "order_created"
  | "payment_confirmed"
  | "shipped"
  | "out_for_delivery"
  | "delivered"
  | "abandoned_checkout"
  | "unpaid_reminder"
  | "review_request"
  | "thank_you";

export const BUYER_RECIPES: Array<{
  id: BuyerRecipe;
  label: string;
  when: string;
  kind: "transactional" | "marketing";
}> = [
  { id: "order_created", label: "Order received", when: "Right after the buyer orders", kind: "transactional" },
  { id: "payment_confirmed", label: "Payment confirmed", when: "When you (or PayMongo) confirm the payment", kind: "transactional" },
  { id: "shipped", label: "Rider booked / ready for pickup", when: "When a rider is booked, or a pickup order is ready", kind: "transactional" },
  { id: "out_for_delivery", label: "Out for delivery", when: "When the rider has the parcel (with the COD amount)", kind: "transactional" },
  { id: "delivered", label: "Delivered", when: "When the order is delivered or picked up", kind: "transactional" },
  {
    id: "abandoned_checkout",
    label: "Unfinished checkout",
    when: "30 min and 24 h after a buyer stops at checkout — only if they ticked SMS reminders",
    kind: "marketing",
  },
  {
    id: "unpaid_reminder",
    label: "Unpaid order reminder",
    when: "6 h after an e-wallet order with no payment — only if they ticked SMS reminders",
    kind: "marketing",
  },
  {
    id: "review_request",
    label: "Ask for a review",
    when: "2 days after delivery, once — only if they ticked SMS reminders and weren't already asked by email.",
    kind: "marketing",
  },
  {
    id: "thank_you",
    label: "Thank-you note",
    when: "1 day after delivery, once — only if they ticked SMS reminders. Off until you turn it on.",
    kind: "marketing",
  },
];

/** Recipes that stay off until the seller turns them on (new texts shouldn't start costing credits by themselves). */
/** Off until the seller turns them on. The review ask is on by default since Dec 2026 (every plan). */
export const OPT_IN_RECIPES: ReadonlySet<BuyerRecipe> = new Set<BuyerRecipe>(["thank_you"]);

/**
 * The follow-up funnel (reminders, thank-you): a Pro (growth) plan feature. Order-update texts and
 * the review ask stay on every plan, Free included (reviews make small sellers known).
 */
export const FUNNEL_RECIPES: ReadonlySet<BuyerRecipe> = new Set<BuyerRecipe>([
  "abandoned_checkout",
  "unpaid_reminder",
  "thank_you",
]);

const PAYMENT_NAMES: Record<string, string> = {
  gcash: "GCash",
  paymaya: "Maya",
  maya: "Maya",
  bank: "bank transfer",
  qrph: "QR Ph",
  card: "card",
};

/** "₱1,890.00" / "1890" → "P1,890" (ASCII, no centavos unless needed). */
export function smsPeso(amount: number | string): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "P0";
  const fixed = Math.round(n * 100) / 100;
  return `P${fixed.toLocaleString("en-US", { minimumFractionDigits: fixed % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

/** Shop name as an SMS prefix: ASCII-folded, trimmed to 30 chars. */
export function smsShopName(name: string): string {
  const ascii = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const clean = ascii || "Your shop";
  return clean.length > 30 ? `${clean.slice(0, 29).trimEnd()}.` : clean;
}

function asciiText(text: string, max: number): string {
  const s = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}.` : s;
}

export interface OrderSmsContext {
  shopName: string;
  orderNumber: string;
  total: number | string;
  paymentMethod: string;
  /** "delivery" | "pickup" */
  deliveryType: string;
  /** Buyer's order page (with access token). */
  orderUrl?: string | null;
  /** Shop's pickup address (pickup orders). */
  pickupAddress?: string | null;
  /** Courier name for "rider booked", e.g. "Lalamove". */
  courier?: string | null;
  /** Phase 24: parcel waybill number (J&T, LBC…). Switches the text to "shipped". */
  trackingNumber?: string | null;
  /** Payment still due on handover (COD not yet collected). */
  codDue?: boolean;
  /** COD follow-up: the shop packs once the buyer confirms on the order page. */
  codConfirm?: boolean;
}

export function orderCreatedSms(c: OrderSmsContext): string {
  const shop = smsShopName(c.shopName);
  const total = smsPeso(c.total);
  const pickup = c.deliveryType === "pickup";
  const track = c.orderUrl ? ` ${c.orderUrl}` : "";
  if (c.paymentMethod === "gift_card") {
    return `${shop}: Salamat sa order! #${c.orderNumber} - ${total}, bayad na gamit ang gift card/store credit. Ite-text ka namin kapag ready na.${track}`;
  }
  if (c.paymentMethod === "cod") {
    return pickup
      ? `${shop}: Salamat sa order! #${c.orderNumber} - ${total}, bayad pag-pickup. Ite-text ka namin kapag ready na.${track}`
      : c.codConfirm && c.orderUrl
        ? `${shop}: Salamat sa order! #${c.orderNumber} - ${total}, COD. I-confirm po dito para ma-pack na:${track}`
        : `${shop}: Salamat sa order! #${c.orderNumber} - ${total}, COD. Ite-text ka namin kapag paalis na.${track}`;
  }
  const via = PAYMENT_NAMES[c.paymentMethod] ?? "e-wallet";
  return `${shop}: Order #${c.orderNumber} - ${total}. Magbayad via ${via} at i-upload ang resibo dito para ma-process:${track || " (see order page)"}`;
}

export function paymentConfirmedSms(c: OrderSmsContext): string {
  const track = c.orderUrl ? ` Track: ${c.orderUrl}` : "";
  return `${smsShopName(c.shopName)}: Natanggap na ang bayad mo (${smsPeso(c.total)}) para sa order #${c.orderNumber}. Ihahanda na namin ito!${track}`;
}

export function riderBookedSms(c: OrderSmsContext): string {
  const via = c.courier ? ` via ${asciiText(c.courier, 20)}` : "";
  const track = c.orderUrl ? ` Track: ${c.orderUrl}` : "";
  if (c.trackingNumber) {
    const no = c.trackingNumber.replace(/[^A-Za-z0-9-]/g, "").slice(0, 40);
    return `${smsShopName(c.shopName)}: Naipadala na ang order #${c.orderNumber}${via}. Tracking no. ${no}.${track}`;
  }
  return `${smsShopName(c.shopName)}: May rider na ang order #${c.orderNumber}${via}. Ite-text ka namin kapag paparating na.${track}`;
}

export function readyForPickupSms(c: OrderSmsContext): string {
  const where = c.pickupAddress?.trim() ? ` Pickup: ${asciiText(c.pickupAddress, 80)}.` : "";
  const pay = c.codDue ? ` Bayad: ${smsPeso(c.total)} cash.` : "";
  return `${smsShopName(c.shopName)}: Ready na for pickup ang order #${c.orderNumber}!${where}${pay}`;
}

export function outForDeliverySms(c: OrderSmsContext): string {
  const pay = c.codDue ? ` Pakihanda ang ${smsPeso(c.total)} cash.` : "";
  return `${smsShopName(c.shopName)}: Paparating na ang order #${c.orderNumber}!${pay}`;
}

export function deliveredSms(c: OrderSmsContext): string {
  const verb = c.deliveryType === "pickup" ? "Na-pickup na" : "Na-deliver na";
  return `${smsShopName(c.shopName)}: ${verb} ang order #${c.orderNumber}. Salamat sa pagbili!`;
}

export function abandonedCheckoutSms(input: {
  shopName: string;
  productTitle?: string | null;
  url: string;
  step: 1 | 2;
}): string {
  const shop = smsShopName(input.shopName);
  const what = input.productTitle ? asciiText(input.productTitle, 40) : "";
  return input.step === 1
    ? `${shop}: Hindi pa tapos ang order mo${what ? ` ng ${what}` : ""}. Ituloy dito: ${input.url}`
    : `${shop}: Available pa ${what ? `ang ${what}` : "ang order mo"}! Order na bago maubos: ${input.url}`;
}

export function unpaidReminderSms(c: OrderSmsContext): string {
  const via = PAYMENT_NAMES[c.paymentMethod] ?? "e-wallet";
  return `${smsShopName(c.shopName)}: Paalala - hindi pa bayad ang order #${c.orderNumber} (${smsPeso(c.total)}). Magbayad via ${via} at i-upload ang resibo: ${c.orderUrl ?? ""}`.trim();
}

// ─── Seller alerts ───────────────────────────────────────────────────────────

export function sellerNewOrderSms(input: { orderNumber: string; total: number | string; buyerName?: string | null; paymentMethod: string }): string {
  const from = input.buyerName?.trim() ? ` mula kay ${asciiText(input.buyerName, 30)}` : "";
  const pay = input.paymentMethod === "cod" ? "COD" : (PAYMENT_NAMES[input.paymentMethod] ?? input.paymentMethod);
  return `Guma One: Bagong order #${input.orderNumber} - ${smsPeso(input.total)} (${pay})${from}. Buksan ang Orders para i-handle.`;
}

export function sellerProofSubmittedSms(input: { orderNumber: string; total: number | string }): string {
  return `Guma One: May payment proof na ang order #${input.orderNumber} (${smsPeso(input.total)}). I-check sa GCash/Maya mo at i-confirm sa Orders.`;
}

export function sellerDeliveryFailedSms(input: { orderNumber: string }): string {
  return `Guma One: Hindi na-deliver ang order #${input.orderNumber}. Buksan ang Orders para ayusin ang delivery.`;
}

// ─── Timing ──────────────────────────────────────────────────────────────────

/** Manila hour (UTC+8, no DST). */
export function manilaHour(now = new Date()): number {
  return (now.getUTCHours() + 8) % 24;
}

/** Reminders are never sent 9 PM – 8 AM Manila time (they wait for morning). */
export function isQuietHours(now = new Date()): boolean {
  const h = manilaHour(now);
  return h >= 21 || h < 8;
}

/** Recipe toggles: missing = on, except opt-in recipes (missing = off). */
export function isRecipeEnabled(
  automations: Partial<Record<string, boolean>> | null | undefined,
  recipe: BuyerRecipe
): boolean {
  if (OPT_IN_RECIPES.has(recipe)) return automations?.[recipe] === true;
  return automations?.[recipe] !== false;
}

/** Phase 22: the buyer asked to be told when a sold-out item is back. ASCII only. */
export function backInStockSms(input: { shopName: string; productTitle: string; variantTitle?: string | null; url: string }): string {
  const what = asciiText(input.variantTitle ? `${input.productTitle} (${input.variantTitle})` : input.productTitle, 50);
  return `${smsShopName(input.shopName)}: May stock na ulit ang ${what}! Order na habang meron pa: ${input.url}`;
}

/** Phase 23: "Kumusta ang order mo?" with the order link (where the review form is). ASCII only. */
export function reviewRequestSms(c: OrderSmsContext): string {
  return `${smsShopName(c.shopName)}: Kumusta ang order #${c.orderNumber}? I-rate ang items mo dito, salamat! ${c.orderUrl ?? ""}`.trim();
}

/** Thank-you note 1 day after delivery, with the shop link for the next order. ASCII only. */
export function thankYouSms(c: OrderSmsContext & { buyerName?: string | null; shopUrl: string }): string {
  const first = asciiText((c.buyerName ?? "").trim().split(/\s+/)[0] ?? "", 20);
  const hi = first ? `Salamat, ${first}!` : "Salamat!";
  return `${smsShopName(c.shopName)}: ${hi} Sana nagustuhan mo ang order #${c.orderNumber}. Pag kailangan mo ulit, nandito lang kami: ${c.shopUrl}`;
}

// ─── POS receipt ─────────────────────────────────────────────────────────────

export function posReceiptSms(r: {
  shopName: string;
  orderNumber: string;
  createdAt: Date | string;
  items: Array<{ title: string; quantity: number; lineTotal: number }>;
  totals: { total: number; discountAmount: number };
  change: number;
}): string {
  const shop = smsShopName(r.shopName);
  const when = new Date(r.createdAt).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const lines = r.items.slice(0, 4).map((i) => `${i.quantity}x ${asciiText(i.title, 22)} ${smsPeso(i.lineTotal)}`);
  if (r.items.length > 4) lines.push(`+${r.items.length - 4} more`);
  const discount = r.totals.discountAmount > 0 ? ` Disc -${smsPeso(r.totals.discountAmount)}.` : "";
  const change = r.change > 0 ? ` Sukli ${smsPeso(r.change)}.` : "";
  return `${shop} receipt #${r.orderNumber} ${asciiText(when, 20)}: ${lines.join("; ")}.${discount} Total ${smsPeso(r.totals.total)}.${change} Salamat!`;
}

// ─── Phase 14: SMS campaigns ─────────────────────────────────────────────────

/** Most a campaign message can be before the shop prefix, link and opt-out footer. */
export const CAMPAIGN_BODY_MAX = 300;

/**
 * A promo text: "Shop: <message> <link>". ASCII only (₱ → P, emoji dropped) so it goes out
 * as cheap GSM-7 segments; {name} becomes the buyer's first name (or "po"). The caller adds
 * the signed opt-out footer (withOptOutFooter) — campaigns are marketing.
 */
export function campaignSms(input: { shopName: string; body: string; buyerName?: string | null; link?: string | null }): string {
  const first = (input.buyerName ?? "").trim().split(/\s+/)[0] ?? "";
  const personal = input.body.replace(/\{name\}/gi, first ? asciiText(first, 20) : "po").replace(/₱\s?/g, "P");
  const text = asciiText(personal, CAMPAIGN_BODY_MAX);
  return `${smsShopName(input.shopName)}: ${text}${input.link ? ` ${input.link}` : ""}`;
}

/** SMS segments a message will use (GSM-7: 160 / 153 per part). */
export function smsSegments(text: string): number {
  // eslint-disable-next-line no-control-regex
  const unicode = /[^\x00-\x7F]/.test(text);
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  return text.length <= single ? 1 : Math.ceil(text.length / multi);
}
