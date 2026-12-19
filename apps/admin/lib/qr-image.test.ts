import { test } from "node:test";
import assert from "node:assert/strict";
import jsQR from "jsqr";
import QRCode from "qrcode";
import { decodeQrPixels, qrScanSizes } from "./qr-image";

/** Draws a QR as RGBA pixels, `scale` pixels per square with a 4-square white border. */
function pixelsOf(text: string, scale: number) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const side = (modules.size + 8) * scale;
  const px = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const row = Math.floor(y / scale) - 4;
      const col = Math.floor(x / scale) - 4;
      const inside = row >= 0 && col >= 0 && row < modules.size && col < modules.size;
      if (inside && modules.get(row, col)) px.fill(0, (y * side + x) * 4, (y * side + x) * 4 + 3);
    }
  }
  return { px, side };
}

test("reads a QR Ph code exactly, character for character", () => {
  // Made-up account, QR Ph shape.
  const payload = "00020101021127460012com.p2pqrpay0111GXCHPHM2XXX0311091755501015204601653036085802PH5909JOURNEY T6008PAMPANGA6304ABCD";
  const { px, side } = pixelsOf(payload, 6);
  assert.equal(decodeQrPixels(jsQR, px, side, side), payload);
});

test("a picture with no QR gives null", () => {
  assert.equal(decodeQrPixels(jsQR, new Uint8ClampedArray(200 * 200 * 4).fill(255), 200, 200), null);
});

test("scan sizes: shrinks big pictures, keeps the shape, never enlarges", () => {
  assert.deepEqual(qrScanSizes(1080, 2400), [
    { width: 720, height: 1600 },
    { width: 450, height: 1000 },
    { width: 270, height: 600 },
  ]);
  assert.deepEqual(qrScanSizes(300, 300), [{ width: 300, height: 300 }]);
});
