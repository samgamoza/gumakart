/** Mobile-number sign-up and sign-in: code keys, signup tickets and the phone-confirmed session flag. No database. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createSignupTicket, phoneCodeKey, phoneFromCodeKey, readSignupTicket } from "./email-code";
import { createSessionToken, verifySessionToken } from "./session";
import type { SessionUser } from "./types";

process.env.AUTH_SECRET ??= "test-only-auth-secret-at-least-32-characters";

describe("phone code keys", () => {
  it("accepts the usual ways people type a PH mobile number", () => {
    for (const raw of ["09171234567", "0917 123 4567", "+63 917 123 4567", "639171234567", "9171234567"]) {
      assert.equal(phoneCodeKey(raw), "tel:09171234567", raw);
    }
  });

  it("refuses anything that isn't a PH mobile", () => {
    for (const raw of ["", "12345", "0817123456", "+1 415 555 0100", "seller@example.com"]) {
      assert.equal(phoneCodeKey(raw), null, raw);
    }
  });

  it("tells phone keys from emails", () => {
    assert.equal(phoneFromCodeKey("tel:09171234567"), "09171234567");
    assert.equal(phoneFromCodeKey("seller@example.com"), null);
  });

  it("a signup ticket carries the phone key through unchanged", async () => {
    const ticket = await createSignupTicket("tel:09171234567");
    assert.equal(await readSignupTicket(ticket), "tel:09171234567");
  });
});

describe("phone-confirmed sessions", () => {
  const base: SessionUser = {
    userId: "00000000-0000-4000-8000-000000000001",
    email: "",
    role: "seller_owner",
    tenantId: "00000000-0000-4000-8000-000000000002",
    tenantSlug: "aling-nena",
    tenantName: "Aling Nena",
    displayName: "Aling Nena",
    emailVerified: false,
    needsShopSetup: false,
    sessionVersion: 0,
  };

  it("keeps phoneVerified through the cookie", async () => {
    const session = await verifySessionToken(await createSessionToken({ ...base, phoneVerified: true }));
    assert.equal(session?.phoneVerified, true);
    assert.equal(session?.emailVerified, false);
    assert.equal(session?.email, "");
  });

  it("leaves it off for email accounts", async () => {
    const session = await verifySessionToken(await createSessionToken({ ...base, email: "seller@example.com", emailVerified: true }));
    assert.equal(session?.phoneVerified, undefined);
  });
});
