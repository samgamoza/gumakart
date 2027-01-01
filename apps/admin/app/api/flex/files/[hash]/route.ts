import { FLEX_LIMITS, flexFileFits, flexFileKey, getFlexFile, isFlexHash, recordFlexFile } from "@gumakart/db";
import { flexCors, flexError, flexJson, flexPreflight, flexUserId } from "@/lib/flex-http";
import { r2Get, r2Put } from "@/lib/r2-uploads";

export const dynamic = "force-dynamic";
export const OPTIONS = flexPreflight;

type Context = { params: Promise<{ hash: string }> };

/** Pictures only. No SVG: it can carry script. */
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function GET(request: Request, context: Context) {
  const userId = await flexUserId(request);
  if (!userId) return flexError(request, 401, "Sign in again.");
  const { hash } = await context.params;
  if (!isFlexHash(hash)) return flexError(request, 400, "Unknown file.");
  const meta = await getFlexFile(userId, hash);
  const file = meta ? await r2Get(flexFileKey(userId, hash)) : null;
  if (!meta || !file) return flexError(request, 404, "Not found.");
  return new Response(file.body, {
    headers: {
      "Content-Type": meta.contentType,
      "Content-Length": String(file.body.byteLength),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      ...flexCors(request),
    },
  });
}

/** The body is the picture. Its SHA-256 must be the hash in the address, so a file can't be swapped. */
export async function PUT(request: Request, context: Context) {
  const userId = await flexUserId(request);
  if (!userId) return flexError(request, 401, "Sign in again.");
  const { hash } = await context.params;
  if (!isFlexHash(hash)) return flexError(request, 400, "Unknown file.");
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!IMAGE_TYPES.has(contentType)) return flexError(request, 415, "Only JPG, PNG, WebP or GIF pictures can be saved.");
  if (Number(request.headers.get("content-length") ?? 0) > FLEX_LIMITS.fileBytes) return flexError(request, 413, "That picture is too large.");
  const body = await request.arrayBuffer();
  if (!body.byteLength || body.byteLength > FLEX_LIMITS.fileBytes) return flexError(request, 413, "That picture is too large.");
  if (hex(await crypto.subtle.digest("SHA-256", body)) !== hash) return flexError(request, 400, "The picture doesn't match its name.");
  if (await getFlexFile(userId, hash)) return flexJson(request, { result: "saved" });
  if (!(await flexFileFits(userId, body.byteLength))) return flexError(request, 507, "Your account's photo storage is full. Delete projects you no longer need.");
  if (!(await r2Put(flexFileKey(userId, hash), body, contentType))) return flexError(request, 503, "Photo storage isn't available right now.");
  await recordFlexFile(userId, hash, body.byteLength, contentType);
  return flexJson(request, { result: "saved" });
}
