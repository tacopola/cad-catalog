import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    environment: "node",
    // Server code checks env vars when it loads
    env: {
      NODE_ENV: "test",
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://unused:unused@localhost:1/unused",
      APP_URL: "http://app.test",
      COOKIE_SECURE: "false",
      S3_BUCKET: process.env.S3_TEST_BUCKET ?? "test-bucket",
      S3_REGION: "us-east-1",
      S3_ACCESS_KEY_ID: process.env.S3_TEST_ACCESS_KEY_ID ?? "test",
      S3_SECRET_ACCESS_KEY: process.env.S3_TEST_SECRET_ACCESS_KEY ?? "test",
      S3_ENDPOINT: process.env.S3_TEST_ENDPOINT ?? "http://s3.test:9000",
      S3_FORCE_PATH_STYLE: "true",
      MAIL_DRIVER: "log",
      MAIL_FROM: "drawings@test.local",
      LOG_LEVEL: "silent",
    },
    fileParallelism: false,
  },
});
