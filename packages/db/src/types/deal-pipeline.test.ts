/** GumaChat deal pipeline and cross-channel identity: stage order, legal moves, phone matching. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canonicalPhMobile, phoneForStorage, phoneMatchVariants } from "./chat-identity";
import {
  ACTIVE_DEAL_STAGES,
  DEAL_STAGES,
  LOOP_STAGES,
  STAGE_LABELS,
  WORKFLOW_STEPS,
  canTransition,
  conversionStatusForStage,
  isActiveDealStage,
  isDealStage,
  nextStage,
  stageForConversionStatus,
  stageRank,
  stepForStage,
} from "./deal-pipeline";

describe("deal pipeline stages", () => {
  it("has six loop stages in order, one step each, and lost off the loop", () => {
    assert.deepEqual([...LOOP_STAGES], ["NEW_LEAD", "INTERESTED", "QUOTED", "PAYMENT_PENDING", "CLOSED_WON", "FULFILLED"]);
    assert.deepEqual(WORKFLOW_STEPS.map((s) => s.stage), [...LOOP_STAGES]);
    assert.deepEqual(WORKFLOW_STEPS.map((s) => s.number), [1, 2, 3, 4, 5, 6]);
    assert.equal(stepForStage("CLOSED_LOST"), null);
    assert.equal(stepForStage("QUOTED")?.label, "Quote");
    for (const stage of DEAL_STAGES) assert.ok(STAGE_LABELS[stage], `label for ${stage}`);
  });

  it("walks the loop forward and stops at delivered and at lost", () => {
    assert.equal(nextStage("NEW_LEAD"), "INTERESTED");
    assert.equal(nextStage("PAYMENT_PENDING"), "CLOSED_WON");
    assert.equal(nextStage("CLOSED_WON"), "FULFILLED");
    assert.equal(nextStage("FULFILLED"), null);
    assert.equal(nextStage("CLOSED_LOST"), null);
    assert.ok(stageRank("QUOTED") < stageRank("PAYMENT_PENDING"));
  });

  it("knows which stages are still being worked", () => {
    assert.deepEqual(ACTIVE_DEAL_STAGES, ["NEW_LEAD", "INTERESTED", "QUOTED", "PAYMENT_PENDING"]);
    assert.equal(isActiveDealStage("QUOTED"), true);
    assert.equal(isActiveDealStage("CLOSED_WON"), false);
    assert.equal(isDealStage("QUOTED"), true);
    assert.equal(isDealStage("quoted"), false);
    assert.equal(isDealStage(null), false);
  });
});

describe("legal stage moves", () => {
  it("moves forward only, and may skip steps", () => {
    assert.equal(canTransition("NEW_LEAD", "INTERESTED"), true);
    assert.equal(canTransition("NEW_LEAD", "PAYMENT_PENDING"), true);
    assert.equal(canTransition("QUOTED", "INTERESTED"), false);
    assert.equal(canTransition("CLOSED_WON", "PAYMENT_PENDING"), false);
    assert.equal(canTransition("QUOTED", "QUOTED"), true);
  });

  it("only a paid deal can be delivered", () => {
    assert.equal(canTransition("CLOSED_WON", "FULFILLED"), true);
    for (const from of ["NEW_LEAD", "INTERESTED", "QUOTED", "PAYMENT_PENDING", "CLOSED_LOST"] as const) {
      assert.equal(canTransition(from, "FULFILLED"), false, `${from} must not jump to delivered`);
    }
  });

  it("any live or paid deal can be lost; a delivered or lost one cannot", () => {
    for (const from of ["NEW_LEAD", "INTERESTED", "QUOTED", "PAYMENT_PENDING", "CLOSED_WON"] as const) {
      assert.equal(canTransition(from, "CLOSED_LOST"), true, `${from} can be lost`);
    }
    assert.equal(canTransition("FULFILLED", "CLOSED_LOST"), false);
  });

  it("a lost deal can only be reopened as a new lead", () => {
    assert.equal(canTransition("CLOSED_LOST", "NEW_LEAD"), true);
    for (const to of ["INTERESTED", "QUOTED", "PAYMENT_PENDING", "CLOSED_WON", "FULFILLED"] as const) {
      assert.equal(canTransition("CLOSED_LOST", to), false, `lost must not jump to ${to}`);
    }
  });

  it("a delivered deal is final", () => {
    for (const to of DEAL_STAGES) {
      assert.equal(canTransition("FULFILLED", to), to === "FULFILLED", `delivered → ${to}`);
    }
  });
});

describe("pipeline and the older chat conversion status", () => {
  it("starts a deal at the stage the chat had already reached", () => {
    assert.equal(stageForConversionStatus("open"), "NEW_LEAD");
    assert.equal(stageForConversionStatus("cart"), "INTERESTED");
    assert.equal(stageForConversionStatus("checkout_started"), "PAYMENT_PENDING");
    assert.equal(stageForConversionStatus("converted"), "CLOSED_WON");
    assert.equal(stageForConversionStatus("lost"), "CLOSED_LOST");
    // "escalated" says a person is answering, not how far the sale is.
    assert.equal(stageForConversionStatus("escalated"), "NEW_LEAD");
  });

  it("gives every stage a conversion status, and never writes 'escalated'", () => {
    assert.equal(conversionStatusForStage("NEW_LEAD"), "open");
    assert.equal(conversionStatusForStage("QUOTED"), "cart");
    assert.equal(conversionStatusForStage("PAYMENT_PENDING"), "checkout_started");
    assert.equal(conversionStatusForStage("CLOSED_WON"), "converted");
    assert.equal(conversionStatusForStage("FULFILLED"), "converted");
    assert.equal(conversionStatusForStage("CLOSED_LOST"), "lost");
  });

  it("round-trips: the stage a status starts at maps back to that status", () => {
    for (const status of ["open", "cart", "checkout_started", "converted", "lost"] as const) {
      assert.equal(conversionStatusForStage(stageForConversionStatus(status)), status);
    }
  });
});

describe("matching a buyer's phone across spellings", () => {
  it("reads a Philippine mobile number however it was typed", () => {
    for (const typed of ["09171234567", "+639171234567", "639171234567", "9171234567", "0917 123 4567", "+63 (917) 123-4567"]) {
      assert.equal(canonicalPhMobile(typed), "09171234567", typed);
    }
    assert.equal(canonicalPhMobile("0281234567"), null); // landline
    assert.equal(canonicalPhMobile(""), null);
    assert.equal(canonicalPhMobile(null), null);
  });

  it("stores PH mobiles in one form and keeps other numbers as digits", () => {
    assert.equal(phoneForStorage("+63 917 123 4567"), "09171234567");
    assert.equal(phoneForStorage("+1 (415) 555-0100"), "+14155550100");
    assert.equal(phoneForStorage("12345"), null); // too short to be a number
    assert.equal(phoneForStorage("+123456789012345678901"), null); // longer than the column
    assert.equal(phoneForStorage("call me"), null);
  });

  it("lists every stored spelling of the same PH mobile", () => {
    assert.deepEqual(phoneMatchVariants("+639171234567"), ["09171234567", "+639171234567", "639171234567", "9171234567"]);
    assert.deepEqual(phoneMatchVariants("0917-123-4567"), phoneMatchVariants("9171234567"));
    assert.deepEqual(phoneMatchVariants("+14155550100"), ["+14155550100"]);
    assert.deepEqual(phoneMatchVariants("nope"), []);
  });
});
