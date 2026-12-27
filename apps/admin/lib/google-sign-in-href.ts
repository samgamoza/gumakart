/** Link for the "Continue with Google" button. `next` is where to go afterwards; the server re-checks it. */
export function googleSignInHref(intent: "login" | "signup", next?: string | null): string {
  const query = new URLSearchParams({ intent });
  if (next) query.set("next", next);
  return `/api/auth/google?${query.toString()}`;
}
