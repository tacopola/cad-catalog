import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { db } from "../../db";
import { authTokens, sessions, users } from "../../db/schema";

export async function createSession(idHash: string, userId: string, expiresAt: Date) {
  await db.insert(sessions).values({ idHash, userId, expiresAt });
}

export async function findSessionUser(idHash: string, now: Date) {
  const [row] = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.idHash, idHash), gt(sessions.expiresAt, now)));
  return row;
}

export async function touchSession(idHash: string, now: Date, expiresAt: Date) {
  await db.update(sessions).set({ lastSeenAt: now, expiresAt }).where(eq(sessions.idHash, idHash));
}

export async function deleteSession(idHash: string) {
  await db.delete(sessions).where(eq(sessions.idHash, idHash));
}

// Signs the user out everywhere
export async function deleteUserSessions(userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

export async function deleteExpiredSessions(now: Date) {
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
}

// One live link per user and purpose: a new one replaces any unused older one
export async function replaceToken(
  userId: string,
  purpose: "invite" | "password_reset",
  tokenHash: string,
  expiresAt: Date
) {
  await db
    .delete(authTokens)
    .where(
      and(eq(authTokens.userId, userId), eq(authTokens.purpose, purpose), isNull(authTokens.usedAt))
    );
  await db.insert(authTokens).values({ userId, purpose, tokenHash, expiresAt });
}

// Marks a valid link used and returns its user, or undefined (wrong, used or expired)
export async function useToken(tokenHash: string, purpose: "invite" | "password_reset", now: Date) {
  const [row] = await db
    .update(authTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(authTokens.tokenHash, tokenHash),
        eq(authTokens.purpose, purpose),
        isNull(authTokens.usedAt),
        gt(authTokens.expiresAt, now)
      )
    )
    .returning({ userId: authTokens.userId });
  return row;
}
