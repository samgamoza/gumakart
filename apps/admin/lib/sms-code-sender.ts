import { allowIntegrationMocks, createSemaphoreClient } from "@gumakart/services";

/**
 * Sign-up and sign-in by mobile number need a real SMS sender (Semaphore). Until SEMAPHORE_API_KEY is
 * set, the mobile option stays hidden and sellers use email or Google. Local dev and tests use the
 * labeled mock and show the code on screen.
 */
export function smsSignInAvailable(): boolean {
  return Boolean(process.env.SEMAPHORE_API_KEY?.trim()) || allowIntegrationMocks();
}

/** Texts a one-time code. Never claims a send that didn't happen. */
export async function deliverSmsCode(
  phone: string,
  code: string,
  purpose: "signup" | "login"
): Promise<{ ok: true; devCode?: string } | { ok: false; error: string }> {
  if (!smsSignInAvailable()) {
    return { ok: false, error: "Text codes aren't available yet. Use email or Google for now." };
  }
  // ASCII only (one SMS segment); never ask the seller to share it.
  const message =
    purpose === "signup"
      ? `GumaKart code: ${code}. Use it to open your shop. Valid 10 min. Huwag ibigay kahit kanino.`
      : `GumaKart sign-in code: ${code}. Valid 10 min. Huwag ibigay kahit kanino.`;
  try {
    const sent = await createSemaphoreClient().send({ to: phone, message, priority: true });
    if (!sent.success) {
      console.error("[auth] SMS code not sent", { error: sent.error });
      return { ok: false, error: "We couldn't text the code right now. Try again in a minute, or use email." };
    }
    return sent.mock ? { ok: true, devCode: code } : { ok: true };
  } catch (error) {
    console.error("[auth] SMS code failed", error);
    return { ok: false, error: "We couldn't text the code right now. Try again in a minute, or use email." };
  }
}
