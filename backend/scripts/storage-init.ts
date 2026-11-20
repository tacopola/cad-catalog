// Self-hosted storage (RustFS: development, tests, and the storage-init service in
// docker-compose.yml): creates the bucket with versioning and a CORS rule for browser
// uploads from APP_URL. An AWS bucket is configured as described in the README
import "dotenv/config";
import {
  CreateBucketCommand,
  PutBucketCorsCommand,
  PutBucketVersioningCommand,
  S3Client,
} from "@aws-sdk/client-s3";

const { S3_BUCKET, S3_REGION, S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, APP_URL } =
  process.env;
if (!S3_BUCKET || !S3_ENDPOINT || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY)
  throw new Error("S3_BUCKET, S3_ENDPOINT and the S3 keys must be set");

const s3 = new S3Client({
  region: S3_REGION || "us-east-1",
  endpoint: S3_ENDPOINT,
  forcePathStyle: true,
  credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
});

async function main() {
  for (let attempt = 1; ; attempt++) {
    try {
      await s3.send(new CreateBucketCommand({ Bucket: S3_BUCKET }));
      break;
    } catch (err) {
      const name = (err as Error).name;
      if (name === "BucketAlreadyOwnedByYou" || name === "BucketAlreadyExists") break;
      // The storage container may still be starting
      if (attempt >= 30) throw err;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  await s3.send(
    new PutBucketVersioningCommand({
      Bucket: S3_BUCKET,
      VersioningConfiguration: { Status: "Enabled" },
    })
  );
  await s3.send(
    new PutBucketCorsCommand({
      Bucket: S3_BUCKET,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: [APP_URL || "http://localhost:5173"],
            AllowedMethods: ["PUT"],
            AllowedHeaders: ["content-type", "x-amz-checksum-sha256"],
            ExposeHeaders: ["ETag"],
            MaxAgeSeconds: 3000,
          },
        ],
      },
    })
  );
  console.log(`Bucket ${S3_BUCKET} ready (versioning on, CORS for ${APP_URL}).`);
}

main().catch((err) => {
  console.error("Storage init failed:", err);
  process.exit(1);
});
