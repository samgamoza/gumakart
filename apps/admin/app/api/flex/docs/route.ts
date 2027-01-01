import { listFlexDocs, listFlexFiles } from "@gumakart/db";
import { flexError, flexJson, flexPreflight, flexUserId } from "@/lib/flex-http";

export const dynamic = "force-dynamic";
export const OPTIONS = flexPreflight;

/** What the account holds: every workspace and project with its last change, and the photo hashes. */
export async function GET(request: Request) {
  const userId = await flexUserId(request);
  if (!userId) return flexError(request, 401, "Sign in again.");
  const [docs, files] = await Promise.all([listFlexDocs(userId), listFlexFiles(userId)]);
  return flexJson(request, { docs, files });
}
