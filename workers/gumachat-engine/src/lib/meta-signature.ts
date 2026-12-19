import { timingSafeEqualString } from "./crypto";

/**
 * X-Hub-Signature-256 check: "sha256=" + hex HMAC-SHA256(app secret, raw body).
 * Same rule as verifyMetaSignature in @gumakart/services (channels/meta.ts). It is repeated here
 * because importing @gumakart/services pulls the whole barrel (S3 client, web-push) into the Worker.
 */
export async function verifyMetaSignature(rawBody: string, header: string | null | undefined, appSecret: string): Promise<boolean> {
  if (!header?.startsWith("sha256=") || !appSecret) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  return timingSafeEqualString(hex, header.slice("sha256=".length).toLowerCase());
}

/** Signs a body the way Meta does. Tests and the local smoke check use it. */
export async function signMetaBody(rawBody: string, appSecret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  return "sha256=" + Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}
