import type { ConversionStatus, DealStage } from "../schema/index";

/**
 * The GumaChat deal pipeline (docs: "Guma OS workflow review", 15 December 2026): one buyer
 * conversation moves through six steps, and every step has one owner. This file is the only
 * place that knows the order of the stages and which moves are legal. Screens, the closer and
 * the order orchestrator import from here; none of them spell out a stage order themselves.
 *
 * Capture → Qualify → Quote → Collect → Fulfil → Retain, with "lost" off the loop.
 */

export const DEAL_STAGES = [
  "NEW_LEAD",
  "INTERESTED",
  "QUOTED",
  "PAYMENT_PENDING",
  "CLOSED_WON",
  "FULFILLED",
  "CLOSED_LOST",
] as const satisfies readonly DealStage[];

/** The six stages of the loop, in order. CLOSED_LOST sits outside it. */
export const LOOP_STAGES = ["NEW_LEAD", "INTERESTED", "QUOTED", "PAYMENT_PENDING", "CLOSED_WON", "FULFILLED"] as const satisfies readonly DealStage[];
export type LoopStage = (typeof LOOP_STAGES)[number];

/** Stages still being worked before payment. A chat has at most one deal in these stages. */
export const ACTIVE_DEAL_STAGES: DealStage[] = ["NEW_LEAD", "INTERESTED", "QUOTED", "PAYMENT_PENDING"];

export function isDealStage(value: unknown): value is DealStage {
  return typeof value === "string" && (DEAL_STAGES as readonly string[]).includes(value);
}

export function isActiveDealStage(stage: DealStage): boolean {
  return ACTIVE_DEAL_STAGES.includes(stage);
}

export type WorkflowStep = "CAPTURE" | "QUALIFY" | "QUOTE" | "COLLECT" | "FULFIL" | "RETAIN";

/** Who does the work at a step. These are the names sellers see on the GUMA modules page. */
export type StepOwner = "GumaChat" | "Checkout" | "Delivery";

export interface WorkflowStepDefinition {
  step: WorkflowStep;
  /** 1-based position in the loop. */
  number: number;
  /** The stage a deal sits in while this step is being worked. */
  stage: LoopStage;
  label: string;
  owners: readonly StepOwner[];
  /** What "done" means for this step. */
  outcome: string;
}

export const WORKFLOW_STEPS: readonly WorkflowStepDefinition[] = [
  { step: "CAPTURE", number: 1, stage: "NEW_LEAD", label: "Capture", owners: ["GumaChat"], outcome: "The chat is a deal, tied to the buyer's record once their phone is known." },
  { step: "QUALIFY", number: 2, stage: "INTERESTED", label: "Qualify", owners: ["GumaChat"], outcome: "What the buyer wants and where it goes are known." },
  { step: "QUOTE", number: 3, stage: "QUOTED", label: "Quote", owners: ["GumaChat"], outcome: "Items are priced from the catalog, with the delivery fee." },
  { step: "COLLECT", number: 4, stage: "PAYMENT_PENDING", label: "Collect", owners: ["Checkout", "GumaChat"], outcome: "The buyer has the checkout link and pays or picks COD." },
  { step: "FULFIL", number: 5, stage: "CLOSED_WON", label: "Fulfil", owners: ["Delivery", "GumaChat"], outcome: "The order is packed, handed to the courier and delivered." },
  { step: "RETAIN", number: 6, stage: "FULFILLED", label: "Retain", owners: ["GumaChat"], outcome: "The buyer is thanked, asked for a review and nudged once to order again." },
];

export const STAGE_LABELS: Record<DealStage, string> = {
  NEW_LEAD: "New lead",
  INTERESTED: "Interested",
  QUOTED: "Quoted",
  PAYMENT_PENDING: "Waiting for payment",
  CLOSED_WON: "Ordered, to deliver",
  FULFILLED: "Delivered",
  CLOSED_LOST: "Lost",
};

/** Position in the loop, 0-based. CLOSED_LOST ranks after everything. */
export function stageRank(stage: DealStage): number {
  return DEAL_STAGES.indexOf(stage);
}

export function stepForStage(stage: DealStage): WorkflowStepDefinition | null {
  return WORKFLOW_STEPS.find((s) => s.stage === stage) ?? null;
}

/** The next stage along the loop, or null at its end and for a lost deal. */
export function nextStage(stage: DealStage): DealStage | null {
  if (stage === "CLOSED_LOST" || stage === "FULFILLED") return null;
  return LOOP_STAGES[stageRank(stage) + 1] ?? null;
}

/**
 * Legal stage changes.
 *
 * - Staying in the same stage is allowed and changes nothing.
 * - Any deal can be marked lost, except one that is delivered or already lost.
 * - A lost deal can only be reopened, to NEW_LEAD: the buyer came back.
 * - FULFILLED is only reachable from CLOSED_WON: nothing ships unpaid.
 * - Everything else only moves forward along the loop.
 */
export function canTransition(from: DealStage, to: DealStage): boolean {
  if (from === to) return true;
  if (to === "CLOSED_LOST") return from !== "CLOSED_LOST" && from !== "FULFILLED";
  if (from === "CLOSED_LOST") return to === "NEW_LEAD";
  if (to === "FULFILLED") return from === "CLOSED_WON";
  return stageRank(to) > stageRank(from);
}

/**
 * The deal stage a chat's older conversion status stands for. Used when a deal is first made
 * for a chat that was already in progress. "escalated" says who is answering, not how far the
 * sale is, so it starts as a new lead.
 */
export function stageForConversionStatus(status: ConversionStatus): DealStage {
  switch (status) {
    case "cart":
      return "INTERESTED";
    case "checkout_started":
      return "PAYMENT_PENDING";
    case "converted":
      return "CLOSED_WON";
    case "lost":
      return "CLOSED_LOST";
    case "open":
    case "escalated":
      return "NEW_LEAD";
  }
}

/**
 * The conversion status the older chat screens show for a deal stage. The pipeline is the
 * source of truth; this keeps social_threads.conversion_status in step with it.
 */
export function conversionStatusForStage(stage: DealStage): Exclude<ConversionStatus, "escalated"> {
  switch (stage) {
    case "NEW_LEAD":
      return "open";
    case "INTERESTED":
    case "QUOTED":
      return "cart";
    case "PAYMENT_PENDING":
      return "checkout_started";
    case "CLOSED_WON":
    case "FULFILLED":
      return "converted";
    case "CLOSED_LOST":
      return "lost";
  }
}
