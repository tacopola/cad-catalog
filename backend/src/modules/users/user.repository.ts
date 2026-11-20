import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "../../db";
import { users } from "../../db/schema";

const listColumns = {
  id: users.id,
  email: users.email,
  name: users.name,
  isActive: users.isActive,
  isAdmin: users.isAdmin,
  mustChangePassword: users.mustChangePassword,
  // Hasn't accepted the invite (no password yet)
  invited: sql<boolean>`${users.passwordHash} is null`,
  createdAt: users.createdAt,
};

export const list = () => db.select(listColumns).from(users).orderBy(asc(users.name));

export async function findByEmail(email: string) {
  const [row] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  return row;
}

export async function findById(id: string) {
  const [row] = await db.select().from(users).where(eq(users.id, id));
  return row;
}

export async function create(values: typeof users.$inferInsert) {
  const [row] = await db.insert(users).values(values).returning(listColumns);
  return row;
}

export async function update(id: string, values: Partial<typeof users.$inferInsert>) {
  const [row] = await db.update(users).set(values).where(eq(users.id, id)).returning(listColumns);
  return row;
}

// Active users matching a name or email, for adding project members
export function search(q: string) {
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(
      and(
        eq(users.isActive, true),
        q ? or(ilike(users.name, like), ilike(users.email, like)) : undefined
      )
    )
    .orderBy(asc(users.name))
    .limit(20);
}
