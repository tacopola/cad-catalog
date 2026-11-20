import { env } from "../../config/env";
import { badRequest, unauthorized } from "../../lib/errors";
import { checkPassword, hashPassword } from "../../lib/passwords";
import { hashToken, IDLE_TIMEOUT_MS, newToken, TOUCH_EVERY_MS } from "../../lib/session";
import * as accountEmails from "../notifications/account-emails";
import * as userRepository from "../users/user.repository";
import * as authRepository from "./auth.repository";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  mustChangePassword: boolean;
}

const INVALID_LOGIN = "Invalid email or password.";

export const publicUser = (u: SessionUser): SessionUser => ({
  id: u.id,
  name: u.name,
  email: u.email,
  isAdmin: u.isAdmin,
  mustChangePassword: u.mustChangePassword,
});

async function startSession(userId: string) {
  const token = newToken();
  await authRepository.createSession(
    hashToken(token),
    userId,
    new Date(Date.now() + IDLE_TIMEOUT_MS)
  );
  return token;
}

// Returns the new session token. The old one (if any) is dropped: a fresh id at sign-in
export async function signIn(email: string, password: string, oldToken?: string) {
  const user = await userRepository.findByEmail(email);
  const ok = await checkPassword(user?.passwordHash, password);
  // A deactivated account gets the same answer as a wrong password
  if (!user || !ok || !user.isActive) throw unauthorized(INVALID_LOGIN);
  if (oldToken) await authRepository.deleteSession(hashToken(oldToken));
  return { token: await startSession(user.id), user: publicUser(user) };
}

export async function signOut(token?: string) {
  if (token) await authRepository.deleteSession(hashToken(token));
}

export async function sessionUser(token?: string): Promise<SessionUser | null> {
  if (!token) return null;
  const idHash = hashToken(token);
  const now = new Date();
  const row = await authRepository.findSessionUser(idHash, now);
  if (!row || !row.user.isActive) return null;
  if (now.getTime() - row.session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await authRepository.touchSession(idHash, now, new Date(now.getTime() + IDLE_TIMEOUT_MS));
  }
  return publicUser(row.user);
}

// Signs out every other browser and returns a new token for this one
export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await userRepository.findById(userId);
  if (!user || !(await checkPassword(user.passwordHash, currentPassword)))
    throw unauthorized("Current password is incorrect.");
  await userRepository.update(userId, {
    passwordHash: await hashPassword(newPassword),
    mustChangePassword: false,
  });
  await authRepository.deleteUserSessions(userId);
  return startSession(userId);
}

// Emailed links

const INVITE_TTL_MS = 72 * 60 * 60 * 1000;
const RESET_TTL_MS = 30 * 60 * 1000;

async function issueLink(userId: string, purpose: "invite" | "password_reset") {
  const token = newToken();
  const ttl = purpose === "invite" ? INVITE_TTL_MS : RESET_TTL_MS;
  await authRepository.replaceToken(userId, purpose, hashToken(token), new Date(Date.now() + ttl));
  return `${env.APP_URL}/${purpose === "invite" ? "accept-invite" : "reset-password"}?token=${token}`;
}

// Both return whether the email went out
export async function sendInvite(user: { id: string; email: string; name: string }) {
  return accountEmails.sendInvite(user.email, user.name, await issueLink(user.id, "invite"));
}

export async function sendPasswordReset(user: { id: string; email: string }) {
  return accountEmails.sendPasswordReset(user.email, await issueLink(user.id, "password_reset"));
}

// The invited person chooses their password. They then sign in as usual
export async function acceptInvite(token: string, password: string) {
  const used = await authRepository.useToken(hashToken(token), "invite", new Date());
  const user = used && (await userRepository.findById(used.userId));
  if (!user || !user.isActive || user.passwordHash)
    throw badRequest(
      "This invite link is invalid or has expired. Ask an administrator for a new one.",
      "invalid_link"
    );
  await userRepository.update(user.id, {
    passwordHash: await hashPassword(password),
    mustChangePassword: false,
  });
}

// A new password signs out every device
export async function resetPassword(token: string, password: string) {
  const used = await authRepository.useToken(hashToken(token), "password_reset", new Date());
  const user = used && (await userRepository.findById(used.userId));
  if (!user || !user.isActive)
    throw badRequest(
      "This link is invalid or has expired. Ask an administrator for a new one.",
      "invalid_link"
    );
  await userRepository.update(user.id, {
    passwordHash: await hashPassword(password),
    mustChangePassword: false,
  });
  await authRepository.deleteUserSessions(user.id);
}
