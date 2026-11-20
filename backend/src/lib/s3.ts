import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../config/env";

const client = (endpoint: string | undefined) =>
  new S3Client({
    region: env.S3_REGION,
    endpoint: endpoint || undefined,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
    // The SDK's default adds its own CRC32 checksum to every request, which breaks
    // browser uploads to presigned URLs (the browser can't compute it). We send SHA-256
    // ourselves, so only add checksums where the API requires them
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });

// The API's own calls
export const s3 = client(env.S3_ENDPOINT);
// Presigned links, signed for the address the browser will use
const signer = env.S3_PUBLIC_ENDPOINT ? client(env.S3_PUBLIC_ENDPOINT) : s3;

const Bucket = env.S3_BUCKET;

// The database stores SHA-256 as hex, S3 as base64
export const hexToBase64 = (hex: string) => Buffer.from(hex, "hex").toString("base64");
export const base64ToHex = (b64: string) => Buffer.from(b64, "base64").toString("hex");

export const UPLOAD_URL_SECONDS = 15 * 60;
export const DOWNLOAD_URL_SECONDS = 60;

// Presigned PUT. Content-Length and the SHA-256 are signed, and the checksum stays a
// header (not hoisted into the query string), so S3 rejects any other bytes.
// The browser must send exactly the returned headers
export async function presignPut(key: string, sizeBytes: number, sha256Hex: string) {
  const checksum = hexToBase64(sha256Hex);
  const url = await getSignedUrl(
    signer,
    new PutObjectCommand({ Bucket, Key: key, ContentLength: sizeBytes, ChecksumSHA256: checksum }),
    { expiresIn: UPLOAD_URL_SECONDS, unhoistableHeaders: new Set(["x-amz-checksum-sha256"]) }
  );
  return { url, headers: { "x-amz-checksum-sha256": checksum } };
}

// RFC 6266 filename; displayName is already restricted to [A-Za-z0-9._-]
export async function presignGet(key: string, displayName: string, inline: boolean) {
  const safe = displayName.replace(/[^A-Za-z0-9._-]/g, "-");
  return getSignedUrl(
    signer,
    new GetObjectCommand({
      Bucket,
      Key: key,
      ResponseContentDisposition: `${inline ? "inline" : "attachment"}; filename="${safe}"`,
      ...(inline && safe.toLowerCase().endsWith(".pdf")
        ? { ResponseContentType: "application/pdf" }
        : {}),
    }),
    { expiresIn: DOWNLOAD_URL_SECONDS }
  );
}

// Images shown in the page (project pictures). Longer-lived so the browser can cache them
export function presignImage(key: string, contentType: string) {
  return getSignedUrl(
    signer,
    new GetObjectCommand({
      Bucket,
      Key: key,
      ResponseContentType: contentType,
      ResponseContentDisposition: "inline",
    }),
    { expiresIn: 60 * 60 }
  );
}

// Size and SHA-256 (hex) S3 stored, or null if the object isn't there
export async function head(key: string) {
  try {
    const out = await s3.send(new HeadObjectCommand({ Bucket, Key: key, ChecksumMode: "ENABLED" }));
    return {
      sizeBytes: out.ContentLength ?? 0,
      sha256: out.ChecksumSHA256 ? base64ToHex(out.ChecksumSHA256.split("-")[0]) : null,
    };
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) return null;
    throw err;
  }
}

export async function readBytes(key: string, range?: string): Promise<Uint8Array> {
  const out = await s3.send(new GetObjectCommand({ Bucket, Key: key, Range: range }));
  return out.Body!.transformToByteArray();
}

export async function putBytes(key: string, body: Uint8Array, contentType: string) {
  await s3.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType }));
}
