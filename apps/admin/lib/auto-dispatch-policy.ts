import type { DeliveryPolicy, DeliveryProviderId } from "@gumakart/services";

/** The courier apps auto-dispatch books, in order of preference: GUMA OS's own BayanGo first. */
export const AUTO_COURIERS: DeliveryProviderId[] = ["bayango", "lalamove", "grab"];

/**
 * Auto-dispatch policy: every connected courier app, BayanGo first, whatever the shop picked for
 * checkout fees (that dropdown only sets how delivery is priced). Own rider is never picked
 * automatically: it stays the seller's choice from the order screen.
 */
export function autoPolicy(base: DeliveryPolicy, exclude: DeliveryProviderId[] = []): DeliveryPolicy {
  return { ...base, allow: AUTO_COURIERS.filter((p) => !exclude.includes(p)), preferInHouse: true };
}
