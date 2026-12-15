/**
 * Neon Object Storage for uploads (product photos, KYC documents, payment proofs, review photos).
 *
 * S3-compatible and branch-scoped: a Neon branch gets its own copy of the files and the rows
 * that point at them. `neon deploy` / `neon env pull` write the AWS-standard env vars this
 * reads (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3, AWS_REGION), and the
 * bucket is declared in neon.ts (`uploads`, private).
 *
 * Keys keep the existing layout (products/<tenantId>/<file>, kyc/<tenantId>/<file>, ...), so the
 * app's /uploads/... URLs don't change. The bucket is private: files are always served through
 * the app's own routes, never by a public bucket URL.
 */
import { GetObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";

/** The bucket declared in neon.ts. Override only to point at a differently named bucket. */
export function neonUploadsBucket(): string {
  return process.env.NEON_UPLOADS_BUCKET?.trim() || "uploads";
}

/** True when this environment has Neon Object Storage credentials. */
export function isNeonStorageConfigured(): boolean {
  return Boolean(
    process.env.AWS_ENDPOINT_URL_S3 && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
  );
}

// One client per process; it holds no request state.
let client: S3Client | null = null;

function getClient(): S3Client {
  // Endpoint, region and credentials come from the AWS-standard env vars. Neon requires
  // path-style addressing.
  client ??= new S3Client({
    forcePathStyle: true,
    region: process.env.AWS_REGION || "us-east-1",
    endpoint: process.env.AWS_ENDPOINT_URL_S3,
  });
  return client;
}

/** Stores an object. Returns false when Neon storage isn't configured here. */
export async function neonStoragePut(key: string, body: ArrayBuffer | Uint8Array, contentType: string): Promise<boolean> {
  if (!isNeonStorageConfigured()) return false;
  await getClient().send(
    new PutObjectCommand({
      Bucket: neonUploadsBucket(),
      Key: key,
      Body: body instanceof Uint8Array ? body : new Uint8Array(body),
      ContentType: contentType,
    })
  );
  return true;
}

/** Reads an object, or null when it doesn't exist (or Neon storage isn't configured). */
export async function neonStorageGet(key: string): Promise<{ body: ArrayBuffer; contentType?: string } | null> {
  if (!isNeonStorageConfigured()) return null;
  try {
    const res = await getClient().send(new GetObjectCommand({ Bucket: neonUploadsBucket(), Key: key }));
    if (!res.Body) return null;
    const bytes = await res.Body.transformToByteArray();
    const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return { body, ...(res.ContentType ? { contentType: res.ContentType } : {}) };
  } catch (error) {
    if (error instanceof S3ServiceException && (error.name === "NoSuchKey" || error.$metadata.httpStatusCode === 404)) {
      return null;
    }
    throw error;
  }
}
