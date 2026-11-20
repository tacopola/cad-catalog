import type { Request, Response } from "express";
import { SESSION_COOKIE, sessionCookieOptions } from "../../lib/session";
import { currentUser } from "../../middleware/auth.middleware";
import { changePasswordSchema, loginSchema, setPasswordSchema } from "./auth.schema";
import * as authService from "./auth.service";

const sessionToken = (req: Request): string | undefined => req.cookies?.[SESSION_COOKIE];

export async function login(req: Request, res: Response) {
  const { email, password } = loginSchema.parse(req.body);
  const { token, user } = await authService.signIn(email, password, sessionToken(req));
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions);
  res.json(user);
}

export async function logout(req: Request, res: Response) {
  await authService.signOut(sessionToken(req));
  res.clearCookie(SESSION_COOKIE, sessionCookieOptions);
  res.status(204).end();
}

export function me(req: Request, res: Response) {
  res.json(currentUser(req));
}

export async function changePassword(req: Request, res: Response) {
  const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
  const token = await authService.changePassword(currentUser(req).id, currentPassword, newPassword);
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions);
  res.json({ ...currentUser(req), mustChangePassword: false });
}

export async function acceptInvite(req: Request, res: Response) {
  const { token, password } = setPasswordSchema.parse(req.body);
  await authService.acceptInvite(token, password);
  res.status(204).end();
}

export async function resetPassword(req: Request, res: Response) {
  const { token, password } = setPasswordSchema.parse(req.body);
  await authService.resetPassword(token, password);
  res.clearCookie(SESSION_COOKIE, sessionCookieOptions);
  res.status(204).end();
}
