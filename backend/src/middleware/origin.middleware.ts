import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { AppError, forbidden } from "../lib/errors";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// CSRF defense, together with sameSite=lax cookies: every state-changing request must
// come from the app's own origin, and a request with a body must be JSON (a plain HTML
// form can't send that). Bodyless requests (DELETE, logout) need no content type
export function sameOriginOnly(req: Request, _res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (req.headers.origin !== env.APP_URL) throw forbidden("Cross-site request blocked.");
  const hasBody =
    Number(req.headers["content-length"] ?? 0) > 0 || req.headers["transfer-encoding"];
  if (hasBody && !req.is("application/json"))
    throw new AppError(415, "unsupported_media_type", "Requests must be JSON.");
  next();
}
