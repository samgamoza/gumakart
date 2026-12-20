import { after } from "next/server";

/**
 * GumaChat's closer, comment-to-DM, buyer buttons and recovery nudges now live in
 * @gumakart/chat-runner (packages/chat-runner/src/social-automation.ts), shared with the GumaChat
 * engine (docs/GUMACHAT-ENGINE-SPEC.md, slice 3). Admin re-exports them unchanged; only
 * runAfterResponse stays here, because it needs Next.js's after().
 */
export * from "@gumakart/chat-runner";

// ─── Background work ─────────────────────────────────────────────────────────
/** Work that may take seconds (Graph calls, the AI) runs after Meta gets its 200. */
export function runAfterResponse(tasks: Array<() => Promise<unknown>>, label: string): void {
  const run = async () => {
    for (const task of tasks) {
      try {
        await task();
      } catch (error) {
        console.error(`[${label}] background task failed`, error);
      }
    }
  };
  try {
    after(run);
  } catch {
    void run();
  }
}
