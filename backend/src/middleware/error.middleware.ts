import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { isProduction } from "../config/env";
import { AppError, notFound } from "../lib/errors";
import { logger } from "../lib/logger";
import { TransitionError } from "../modules/revisions/transitions";

const PG_UNIQUE_VIOLATION = "23505";
const PG_FOREIGN_KEY_VIOLATION = "23503";

// Postgres error code (from pg or Drizzle, which wraps it in cause)
function pgErrorCode(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } };
  const code = typeof e?.code === "string" ? e.code : e?.cause?.code;
  return typeof code === "string" ? code : undefined;
}

// Workflow rule codes and the status they map to
const TRANSITION_STATUS: Record<string, number> = {
  not_found: 404,
  not_a_member: 404,
  forbidden: 403,
};

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction) {
  next(notFound("Route not found."));
}

const send = (res: Response, status: number, code: string, message: string, details?: unknown) =>
  res.status(status).json({ error: { code, message, ...(details ? { details } : {}) } });

// Express needs all 4 args to treat this as an error handler
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) return send(res, err.statusCode, err.code, err.message, err.details);
  if (err instanceof TransitionError)
    return send(res, TRANSITION_STATUS[err.code] ?? 409, err.code, err.message);

  if (err instanceof ZodError) {
    const messages = [...new Set(err.issues.map((i) => i.message))];
    return send(
      res,
      400,
      "validation",
      messages.slice(0, 5).join(". "),
      err.issues.map((i) => ({ path: i.path.join("."), message: i.message }))
    );
  }

  const e = err as { type?: string };
  if (e?.type === "entity.parse.failed")
    return send(res, 400, "validation", "Malformed JSON body.");
  if (e?.type === "entity.too.large") return send(res, 413, "too_large", "Request body too large.");

  const code = pgErrorCode(err);
  if (code === PG_UNIQUE_VIOLATION)
    return send(res, 409, "duplicate", "A record with this value already exists.");
  if (code === PG_FOREIGN_KEY_VIOLATION)
    return send(res, 400, "bad_reference", "Referenced record does not exist.");

  logger.error({ err, method: req.method, url: req.originalUrl }, "unhandled error");
  send(
    res,
    500,
    "internal",
    isProduction ? "Internal server error." : String((err as Error)?.message ?? err)
  );
}
