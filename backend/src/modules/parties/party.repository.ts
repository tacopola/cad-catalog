import { asc, eq } from "drizzle-orm";
import { db } from "../../db";
import { parties } from "../../db/schema";

export const list = () => db.select().from(parties).orderBy(asc(parties.name));

export async function findById(id: string) {
  const [row] = await db.select().from(parties).where(eq(parties.id, id));
  return row;
}

export async function create(values: typeof parties.$inferInsert) {
  const [row] = await db.insert(parties).values(values).returning();
  return row;
}

export async function update(id: string, values: Partial<typeof parties.$inferInsert>) {
  const [row] = await db.update(parties).set(values).where(eq(parties.id, id)).returning();
  return row;
}
