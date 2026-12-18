/**
 * Phase 36b — matching statement lines to orders (docs/PHASE-36-GUMAPAY-SPEC.md, "Matching rules").
 *
 * Deterministic, no AI, no I/O. The adapter gives it the shop's open lines, candidate orders and the
 * allocations that already exist; it returns the state the lines should be in. It never confirms a
 * payment: a "proposed" match waits for the seller (decision B).
 *
 * Every run recomputes the proposals from scratch, so a run is safe to repeat: the same input always
 * gives the same plan, and the adapter only writes the difference.
 */
import type { AccountKind } from "../accounts";
import { findOrderKeys, matchableReference, orderNumberKey, orderNumberPrefix } from "./order-ref";

/** How a proposal was found. `manual` = the seller linked it. */
export type MatchRule =
  | "order_ref_amount"
  | "order_ref_split"
  | "order_ref_partial"
  | "order_ref_over"
  | "proof_reference"
  | "manual";

/** Why a line needs the seller's eye instead of a proposal. */
export type ReviewReason =
  | "two_orders_named"
  | "order_closed"
  | "amount_only_one"
  | "amount_only_many"
  | "proof_ref_many"
  | "extra_payment"
  | "over_split"
  | "rejected_by_seller"
  | "reversal_unlinked"
  | "partial_reversal";

export type LineState = "unmatched" | "proposed" | "partial" | "ambiguous" | "reversed";

export interface MatchLine {
  id: string;
  accountKind: AccountKind;
  direction: "in" | "out";
  amountCentavos: number;
  occurredAt: Date;
  providerReference: string | null;
  memo: string | null;
}

/** A line that is already settled (matched, ignored or reversed), kept for reversal lookups. */
export interface SettledLine extends MatchLine {
  status: "matched" | "ignored" | "reversed";
}

export interface MatchOrder {
  id: string;
  orderNumber: string;
  /** Which receiving account the buyer was told to pay (gcash / maya / bank). */
  accountKind: AccountKind | null;
  /** `open` = unpaid or pending verification and not cancelled: can take a payment. */
  state: "open" | "paid" | "cancelled";
  /** Total minus gift card / store credit, in centavos. */
  dueCentavos: number;
  createdAt: Date;
  /** References the buyer typed or the Phase 35a check read from the screenshot. */
  proofReferences: string[];
}

export interface ExistingAllocation {
  lineId: string;
  orderId: string;
  amountCentavos: number;
  rule: MatchRule;
  outcome: "proposed" | "confirmed";
}

export interface MatchInput {
  /** Lines whose state may change: unmatched, proposed, partial or ambiguous (both directions). */
  openLines: MatchLine[];
  /** Matched / ignored / reversed lines with a reference, to find what an outgoing line reverses. */
  settledLines: SettledLine[];
  /** Open orders, plus any closed order that a line names (so "paid to a closed order" can be told). */
  orders: MatchOrder[];
  /** Live allocations: confirmed ones and the seller's manual links are kept as they are. */
  allocations: ExistingAllocation[];
  /** (line, order) pairs the seller said were wrong. Never proposed again. */
  rejectedPairs: Array<{ lineId: string; orderId: string }>;
}

export interface LineOutcome {
  lineId: string;
  state: LineState;
  reviewReason: ReviewReason | null;
  /** Orders the seller is asked to choose between (review), or the order the line is proposed for. */
  orderIds: string[];
  /** Outgoing line: the incoming line it reverses. */
  reversesLineId?: string;
  /** Over-payment on a single proposed line, in centavos. */
  overCentavos?: number;
}

export interface Allocation {
  lineId: string;
  orderId: string;
  amountCentavos: number;
  rule: MatchRule;
}

export interface MatchPlan {
  lines: LineOutcome[];
  /** Proposals that should exist after this run (excluding kept manual and confirmed ones). */
  proposals: Allocation[];
  /** Settled incoming lines that an outgoing line reverses (their confirmed match gets flagged). */
  reversedSettledLineIds: string[];
}

/** How far before a payment an order may have been placed for an amount-only suggestion. */
export const AMOUNT_WINDOW_MS = 72 * 3_600_000;
/** A payment a few minutes before the order (clock skew, buyer paid while checking out). */
const AMOUNT_WINDOW_AFTER_MS = 15 * 60_000;

function byTime(a: MatchLine, b: MatchLine): number {
  return a.occurredAt.getTime() - b.occurredAt.getTime() || a.id.localeCompare(b.id);
}

export function matchPayments(input: MatchInput): MatchPlan {
  const outcomes = new Map<string, LineOutcome>();
  const proposals: Allocation[] = [];
  const reversedSettledLineIds: string[] = [];

  const orderById = new Map(input.orders.map((o) => [o.id, o]));
  const orderByKey = new Map<string, MatchOrder>();
  const prefixes = new Set<string>();
  for (const o of input.orders) {
    const key = orderNumberKey(o.orderNumber);
    const prefix = orderNumberPrefix(o.orderNumber);
    if (key) orderByKey.set(key, o);
    if (prefix) prefixes.add(prefix);
  }
  const rejected = new Set(input.rejectedPairs.map((p) => `${p.lineId}|${p.orderId}`));

  // Kept allocations: confirmed ones and the seller's own links. Their lines are not re-matched.
  const kept = input.allocations.filter((a) => a.outcome === "confirmed" || a.rule === "manual");
  const keptLineIds = new Set(kept.map((a) => a.lineId));
  const keptByOrder = new Map<string, number>();
  for (const a of kept) keptByOrder.set(a.orderId, (keptByOrder.get(a.orderId) ?? 0) + a.amountCentavos);

  const set = (o: LineOutcome) => outcomes.set(o.lineId, o);
  const review = (lineId: string, reason: ReviewReason, orderIds: string[] = []) =>
    set({ lineId, state: "ambiguous", reviewReason: reason, orderIds });

  const lines = [...input.openLines].sort(byTime);
  const consumed = new Set<string>();

  // 1. Outgoing lines first: a reversal takes its incoming line out of matching.
  const inByRef = new Map<string, MatchLine | SettledLine>();
  for (const l of [...input.settledLines, ...lines]) {
    if (l.direction !== "in") continue;
    const ref = matchableReference(l.providerReference);
    if (ref && !inByRef.has(`${l.accountKind}|${ref}`)) inByRef.set(`${l.accountKind}|${ref}`, l);
  }
  for (const out of lines.filter((l) => l.direction === "out")) {
    consumed.add(out.id);
    const ref = matchableReference(out.providerReference);
    const target = ref ? inByRef.get(`${out.accountKind}|${ref}`) : undefined;
    if (!target || ("status" in target && target.status === "reversed")) {
      review(out.id, "reversal_unlinked");
      continue;
    }
    if (target.amountCentavos !== out.amountCentavos) {
      review(out.id, "partial_reversal");
      continue;
    }
    set({ lineId: out.id, state: "reversed", reviewReason: null, orderIds: [], reversesLineId: target.id });
    if ("status" in target) {
      reversedSettledLineIds.push(target.id);
    } else {
      consumed.add(target.id);
      set({ lineId: target.id, state: "reversed", reviewReason: null, orderIds: [] });
    }
  }

  // 2. Incoming lines: find the order each one is for.
  type Pick = { line: MatchLine; via: "order_ref" | "proof_reference" };
  const groups = new Map<string, Pick[]>();
  const amountOnly: MatchLine[] = [];

  for (const line of lines) {
    if (consumed.has(line.id) || line.direction !== "in") continue;
    if (keptLineIds.has(line.id)) continue; // confirmed or linked by the seller: leave alone

    const named = findOrderKeys(`${line.memo ?? ""} ${line.providerReference ?? ""}`, prefixes)
      .map((k) => orderByKey.get(k))
      .filter((o): o is MatchOrder => Boolean(o));

    let order: MatchOrder | undefined;
    let via: Pick["via"] = "order_ref";
    if (named.length > 1) {
      review(line.id, "two_orders_named", named.map((o) => o.id));
      continue;
    }
    if (named.length === 1) {
      order = named[0]!;
      if (order.state !== "open") {
        review(line.id, "order_closed", [order.id]);
        continue;
      }
    } else {
      const ref = matchableReference(line.providerReference);
      const byProof = ref
        ? input.orders.filter(
            (o) => o.state === "open" && o.proofReferences.some((p) => matchableReference(p) === ref)
          )
        : [];
      if (byProof.length > 1) {
        review(line.id, "proof_ref_many", byProof.map((o) => o.id));
        continue;
      }
      if (byProof.length === 1) {
        order = byProof[0]!;
        via = "proof_reference";
      }
    }

    if (!order) {
      amountOnly.push(line);
      continue;
    }
    if (rejected.has(`${line.id}|${order.id}`)) {
      review(line.id, "rejected_by_seller", [order.id]);
      continue;
    }
    const list = groups.get(order.id) ?? [];
    list.push({ line, via });
    groups.set(order.id, list);
  }

  // 3. Per order: do the lines add up to what is still due?
  for (const [orderId, picks] of groups) {
    const order = orderById.get(orderId)!;
    const need = order.dueCentavos - (keptByOrder.get(orderId) ?? 0);
    const sum = picks.reduce((s, p) => s + p.line.amountCentavos, 0);
    const ruleFor = (p: Pick, split: boolean): MatchRule =>
      p.via === "proof_reference" ? "proof_reference" : split ? "order_ref_split" : "order_ref_amount";

    const propose = (chosen: Pick[], rule?: MatchRule, overCentavos?: number) => {
      for (const p of chosen) {
        proposals.push({
          lineId: p.line.id,
          orderId,
          amountCentavos: p.line.amountCentavos,
          rule: rule ?? ruleFor(p, chosen.length > 1),
        });
        set({ lineId: p.line.id, state: "proposed", reviewReason: null, orderIds: [orderId], ...(overCentavos ? { overCentavos } : {}) });
      }
    };

    if (need <= 0) {
      for (const p of picks) review(p.line.id, "extra_payment", [orderId]);
    } else if (sum === need) {
      propose(picks);
    } else if (sum < need) {
      for (const p of picks) {
        proposals.push({ lineId: p.line.id, orderId, amountCentavos: p.line.amountCentavos, rule: "order_ref_partial" });
        set({ lineId: p.line.id, state: "partial", reviewReason: null, orderIds: [orderId] });
      }
    } else if (picks.length === 1) {
      propose(picks, "order_ref_over", sum - need);
    } else {
      // More money than due across several lines: if the earliest lines cover it exactly, the rest
      // is an extra payment (a buyer who paid twice); otherwise the seller sorts it out.
      let running = 0;
      let cut = -1;
      for (let i = 0; i < picks.length; i += 1) {
        running += picks[i]!.line.amountCentavos;
        if (running === need) {
          cut = i + 1;
          break;
        }
        if (running > need) break;
      }
      if (cut > 0) {
        propose(picks.slice(0, cut));
        for (const p of picks.slice(cut)) review(p.line.id, "extra_payment", [orderId]);
      } else {
        for (const p of picks) review(p.line.id, "over_split", [orderId]);
      }
    }
  }

  // 4. No order number and no reference: suggest by amount, never propose.
  const taken = new Set([...groups.keys(), ...keptByOrder.keys()]);
  for (const line of amountOnly) {
    const t = line.occurredAt.getTime();
    const candidates = input.orders.filter(
      (o) =>
        o.state === "open" &&
        !taken.has(o.id) &&
        o.accountKind === line.accountKind &&
        o.dueCentavos === line.amountCentavos &&
        o.createdAt.getTime() >= t - AMOUNT_WINDOW_MS &&
        o.createdAt.getTime() <= t + AMOUNT_WINDOW_AFTER_MS &&
        !rejected.has(`${line.id}|${o.id}`)
    );
    if (candidates.length === 0) set({ lineId: line.id, state: "unmatched", reviewReason: null, orderIds: [] });
    else if (candidates.length === 1) review(line.id, "amount_only_one", [candidates[0]!.id]);
    else review(line.id, "amount_only_many", candidates.map((o) => o.id));
  }

  return {
    lines: lines.filter((l) => outcomes.has(l.id)).map((l) => outcomes.get(l.id)!),
    proposals,
    reversedSettledLineIds,
  };
}
