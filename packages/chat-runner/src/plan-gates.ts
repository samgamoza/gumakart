import { getAiSuiteTier } from "@gumakart/plans";

/** Comment-to-DM triggers and the review loop: Starter and up (Free shops can still save the post). */
export function canAttachTrigger(subscriptionPlan: string | null | undefined): boolean {
  return getAiSuiteTier(subscriptionPlan).legacyFeaturePlan !== "free";
}
