/**
 * The engine's on switch. Fail closed, like GumaChat's retired.ts: only the exact string "1"
 * turns it on. Unset, empty, "true", "0", " 1" or anything else leaves it off, and every route
 * except the health check answers 503.
 *
 * Slice 1 (docs/GUMACHAT-ENGINE-SPEC.md) has no routes to turn on yet; the switch exists so later
 * slices cannot go live by accident.
 */
export interface ModeEnv {
  GUMACHAT_ENGINE?: string | null;
}

export type EngineMode = "off" | "on";

export function engineMode(env: ModeEnv): EngineMode {
  return env.GUMACHAT_ENGINE === "1" ? "on" : "off";
}

export function isEngineOn(env: ModeEnv): boolean {
  return engineMode(env) === "on";
}

export const ENGINE_OFF_RESPONSE = {
  error: "The GumaChat engine is not switched on. Chats are answered by GumaKart admin.",
  gumakart: "https://admin.guma.one",
} as const;
