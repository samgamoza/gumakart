/**
 * Reads the QR code in a picture the seller uploads (Phase 36e, Scan to pay). Uses the browser's own
 * reader when it has one (Chrome on Android and Mac), and jsQR everywhere else: Chrome on Windows,
 * Safari and Firefox have no built-in reader. The picture never leaves the browser.
 */
import type jsQRType from "jsqr";

type Reader = typeof jsQRType;

/** RGBA pixels → the QR text, or null when there is no readable code. */
export function decodeQrPixels(jsQR: Reader, pixels: Uint8ClampedArray, width: number, height: number): string | null {
  return jsQR(pixels, width, height)?.data || null;
}

/**
 * Sizes to try, as the longest side in pixels. A phone screenshot is large; a QR with a logo or blur often
 * reads better smaller. Never enlarges, and caps the first try so a huge photo can't freeze the page.
 */
export function qrScanSizes(width: number, height: number): Array<{ width: number; height: number }> {
  const longest = Math.max(width, height);
  const sides = [...new Set([1600, 1000, 600].map((s) => Math.min(s, longest)))];
  return sides.map((side) => ({
    width: Math.max(1, Math.round((width * side) / longest)),
    height: Math.max(1, Math.round((height * side) / longest)),
  }));
}

type BarcodeDetectorLike = { detect: (source: ImageBitmap) => Promise<Array<{ rawValue: string }>> };
type BarcodeDetectorCtor = new (opts: { formats: string[] }) => BarcodeDetectorLike;

async function readWithBrowser(bitmap: ImageBitmap): Promise<string | null> {
  const Ctor = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (typeof Ctor !== "function") return null;
  try {
    const found = await new Ctor({ formats: ["qr_code"] }).detect(bitmap);
    return found[0]?.rawValue || null;
  } catch {
    return null; // Present but not working on this device: jsQR takes over.
  }
}

/** The text in the picture's QR code, or null when none was found. Throws if the file isn't a picture. */
export async function readQrFromImage(file: Blob): Promise<string | null> {
  const bitmap = await createImageBitmap(file);
  try {
    const native = await readWithBrowser(bitmap);
    if (native) return native;

    // Loaded only when a seller uploads a QR, so the settings page stays light.
    const { default: jsQR } = await import("jsqr");
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    for (const size of qrScanSizes(bitmap.width, bitmap.height)) {
      canvas.width = size.width;
      canvas.height = size.height;
      // White first: a see-through PNG would otherwise read as black on black.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      const text = decodeQrPixels(jsQR, ctx.getImageData(0, 0, size.width, size.height).data, size.width, size.height);
      if (text) return text;
    }
    return null;
  } finally {
    bitmap.close();
  }
}
