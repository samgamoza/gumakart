import { getFlexProductImage } from "@gumakart/db";
import { flexCors, flexError, flexPreflight, flexUserId } from "@/lib/flex-http";
import { readProductImageBuffer } from "@/lib/product-uploads";

export const dynamic = "force-dynamic";
export const OPTIONS = flexPreflight;

type Context = { params: Promise<{ productId: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pictures only, told from the bytes: the stored name or type is not trusted. */
function imageType(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

/**
 * The photo of one of the seller's own products, sent with GumaFlex's CORS headers so the
 * browser app can draw it on a card. Only a product on sale in the caller's own shop.
 */
export async function GET(request: Request, context: Context) {
  const userId = await flexUserId(request);
  if (!userId) return flexError(request, 401, "Sign in again.");
  const { productId } = await context.params;
  if (!UUID.test(productId)) return flexError(request, 404, "Not found.");
  const found = await getFlexProductImage(userId, productId);
  if (!found) return flexError(request, 404, "Not found.");
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = Uint8Array.from(await readProductImageBuffer(found.tenantId, found.imageUrl));
  } catch {
    return flexError(request, 404, "Not found.");
  }
  const type = imageType(bytes);
  if (!type) return flexError(request, 404, "Not found.");
  return new Response(bytes, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      ...flexCors(request),
    },
  });
}
