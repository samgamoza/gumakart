/**
 * Where a new seller goes once their shop is made, when they came to sign in to another Guma app
 * (e.g. GumaFlex). The login page's address has it as `next`; sign-up is several pages and a trip
 * to Google away, so it is kept in this browser tab until the shop is created. One hour, then it's
 * forgotten: someone who comes back later is here for Guma Kart.
 */
const KEY = "gk-return-to";
const MAX_AGE_MS = 3_600_000;
type Box = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Only our own "Sign in with Guma One" address counts, so this can never send anyone to another site. */
export function isAppSignIn(path: string | null | undefined): path is string {
  return !!path && path.length <= 2048 && path.startsWith("/oauth/authorize?") && path.includes("client_id=") && !path.includes("\\");
}

/** Keeps the `next` in this page's address, if it is one. Returns what is kept, new or from before. */
export function captureReturnTo(search: string = window.location.search, box: Box = window.sessionStorage): string | null {
  try {
    const next = new URLSearchParams(search).get("next");
    if (isAppSignIn(next)) {
      box.setItem(KEY, JSON.stringify({ to: next, at: Date.now() }));
      return next;
    }
    const kept = JSON.parse(box.getItem(KEY) ?? "null") as { to?: string; at?: number } | null;
    return kept?.at && Date.now() - kept.at < MAX_AGE_MS && isAppSignIn(kept.to) ? kept.to : null;
  } catch {
    return null; // storage is blocked in this browser: sign-up ends in Guma Kart, as before
  }
}

/** The shop is made: go back to the app that sent the seller. False when they came for Guma Kart itself. */
export function goBackToApp(): boolean {
  const to = captureReturnTo();
  if (!to) return false;
  window.sessionStorage.removeItem(KEY);
  window.location.assign(to); // a full page load: /oauth/authorize answers with a redirect to the app
  return true;
}
