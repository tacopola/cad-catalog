import type { NextFunction, Request, Response } from "express";
import { AppError, forbidden, unauthorized } from "../lib/errors";
import { SESSION_COOKIE } from "../lib/session";
import * as authService from "../modules/auth/auth.service";
import type { SessionUser } from "../modules/auth/auth.service";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      // Set by authenticate
      user?: SessionUser;
    }
  }
}

// Checks the session cookie. The account is read fresh, so a deactivation applies at once
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const user = await authService.sessionUser(req.cookies?.[SESSION_COOKIE]);
  if (!user) throw unauthorized();
  req.user = user;
  next();
}

// Accounts with a temporary password can only change it (and sign out)
export function passwordChanged(req: Request, _res: Response, next: NextFunction) {
  if (currentUser(req).mustChangePassword)
    throw new AppError(403, "password_change_required", "Change your temporary password first.");
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!currentUser(req).isAdmin) throw forbidden();
  next();
}

export function currentUser(req: Request): SessionUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
