import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { drawings, files, revisions } from "../../db/schema";

export async function findWithRevision(fileId: string) {
  const [row] = await db
    .select({ file: files, revision: revisions, drawing: drawings })
    .from(files)
    .innerJoin(revisions, eq(revisions.id, files.revisionId))
    .innerJoin(drawings, eq(drawings.id, revisions.drawingId))
    .where(eq(files.id, fileId));
  return row;
}

export async function findKind(revisionId: string, kind: "pdf" | "pdf_stamped") {
  const [row] = await db
    .select()
    .from(files)
    .where(
      and(eq(files.revisionId, revisionId), eq(files.kind, kind), eq(files.status, "uploaded"))
    );
  return row;
}

export async function update(id: string, values: Partial<typeof files.$inferInsert>) {
  await db.update(files).set(values).where(eq(files.id, id));
}

export async function insert(values: typeof files.$inferInsert) {
  const [row] = await db.insert(files).values(values).returning();
  return row;
}
