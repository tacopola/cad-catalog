import "dotenv/config";
import { z } from "zod";

const flag = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? fallback : v === "true"));

// Check all env vars at startup so a bad config fails right away
const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().int().positive().default(3000),
    LOG_LEVEL: z.string().default("info"),

    // Public base URL: links in emails, QR codes, and the CSRF origin check
    APP_URL: z.url().transform((v) => v.replace(/\/$/, "")),
    // IANA zone for dates in emails and stamps
    APP_TIMEZONE: z.string().default("Asia/Singapore"),

    DATABASE_URL: z.string().min(1, "DATABASE_URL must be set"),
    // Session cookies are secure unless set to "false" (local http)
    COOKIE_SECURE: flag(true),

    S3_BUCKET: z.string().min(1),
    S3_REGION: z.string().min(1),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    // Only for local S3-compatible storage (RustFS)
    S3_ENDPOINT: z.string().optional(),
    // Address the browser uses for presigned links, when it differs from S3_ENDPOINT
    // (e.g. storage in Docker: the API reaches it as storage:9000, browsers as localhost:9000)
    S3_PUBLIC_ENDPOINT: z.string().optional(),
    S3_FORCE_PATH_STYLE: flag(false),

    MAX_FILE_MB: z.coerce.number().positive().default(300),
    MAX_PDF_MB: z.coerce.number().positive().default(100),

    MAIL_DRIVER: z.enum(["resend", "graph", "smtp", "log"]).default("log"),
    MAIL_FROM: z.string().min(1),
    // Resend HTTPS API, same as the dashboard app
    RESEND_API_KEY: z.string().optional(),
    GRAPH_TENANT_ID: z.string().optional(),
    GRAPH_CLIENT_ID: z.string().optional(),
    GRAPH_CLIENT_SECRET: z.string().optional(),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),

    ISSUE_BATCH_MINUTES: z.coerce.number().int().min(0).default(10),
  })
  .superRefine((e, ctx) => {
    if (
      e.MAIL_DRIVER === "graph" &&
      !(e.GRAPH_TENANT_ID && e.GRAPH_CLIENT_ID && e.GRAPH_CLIENT_SECRET)
    )
      ctx.addIssue({
        code: "custom",
        path: ["GRAPH_TENANT_ID"],
        message: "graph driver needs GRAPH_*",
      });
    if (e.MAIL_DRIVER === "resend" && !e.RESEND_API_KEY)
      ctx.addIssue({
        code: "custom",
        path: ["RESEND_API_KEY"],
        message: "resend driver needs RESEND_API_KEY",
      });
    if (e.MAIL_DRIVER === "smtp" && !e.SMTP_HOST)
      ctx.addIssue({ code: "custom", path: ["SMTP_HOST"], message: "smtp driver needs SMTP_HOST" });
  });

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`Invalid environment configuration:\n${problems}`);
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === "production";
