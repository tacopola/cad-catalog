import pino from "pino";
import { env } from "../config/env";

// Never log passwords, session tokens, presigned URLs or email bodies
export const logger = pino({
  level: env.LOG_LEVEL,
  redact: ["req.headers.cookie", "res.headers['set-cookie']", "res.headers.location"],
});
