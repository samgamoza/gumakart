import { NextResponse } from "next/server";
import { applyTrackingEvents, parseSeventeenTrackPush, verifySeventeenTrackSignature } from "@gumakart/db";
import { seventeenTrackKey } from "@gumakart/services";

/**
 * 17TRACK push (TRACKING_UPDATED / TRACKING_STOPPED). Verified with the documented signature:
 * header `sign` = sha256(raw body + "/" + security key). Scans are stored once per parcel and the status
 * is recomputed from all scans, so 17TRACK's retries and out-of-order pushes are harmless.
 * 200 = handled; anything else makes 17TRACK retry (600 s, 1800 s, 3600 s).
 */
let lastRejectLogAt = 0;

/** Rejected pushes are logged (at most once a minute per Worker) so a wrong or rotated key doesn't fail silently. */
function logRejected(reason: string): void {
  const now = Date.now();
  if (now - lastRejectLogAt < 60_000) return;
  lastRejectLogAt = now;
  console.warn(`[webhooks/17track] push rejected: ${reason}`);
}

export async function POST(request: Request) {
  const raw = await request.text();
  const key = seventeenTrackKey();
  const sign = request.headers.get("sign");
  if (!verifySeventeenTrackSignature(raw, sign, key)) {
    logRejected(!key ? "SEVENTEEN_TRACK_API_KEY is not set" : !sign ? "no sign header" : "signature mismatch (check the key matches 17TRACK settings)");
    return NextResponse.json({ ok: false, error: "Bad signature." }, { status: 401 });
  }
  let push;
  try {
    push = parseSeventeenTrackPush(JSON.parse(raw));
  } catch {
    // Signed but unusable: acknowledge so 17TRACK doesn't retry something that will never parse.
    return NextResponse.json({ ok: true, ignored: "unreadable" });
  }
  if (push.event !== "TRACKING_UPDATED") return NextResponse.json({ ok: true, ignored: push.event || "unknown event" });
  try {
    const result = await applyTrackingEvents({ number: push.number, carrier: push.carrier, events: push.events, source: "webhook" });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[webhooks/17track]", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "Could not store the update." }, { status: 500 });
  }
}
