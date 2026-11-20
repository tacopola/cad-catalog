import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "../../db";
import { drawingCounters, drawings, events, files, projects, revisions } from "../../db/schema";

export async function findWithDrawing(revisionId: string) {
  const [row] = await db
    .select({ revision: revisions, drawing: drawings, project: projects })
    .from(revisions)
    .innerJoin(drawings, eq(drawings.id, revisions.drawingId))
    .innerJoin(projects, eq(projects.id, drawings.projectId))
    .where(eq(revisions.id, revisionId));
  return row;
}

// Locks the drawing so two uploads can't both start a revision on it
export async function lockDrawing(drawingId: string, projectId: string) {
  const [row] = await db
    .select()
    .from(drawings)
    .where(and(eq(drawings.id, drawingId), eq(drawings.projectId, projectId)))
    .for("update");
  return row;
}

export async function findDrawingByNo(projectId: string, drawingNo: string) {
  const [row] = await db
    .select({ id: drawings.id })
    .from(drawings)
    .where(and(eq(drawings.projectId, projectId), eq(drawings.drawingNo, drawingNo)));
  return row;
}

// Next sequence for project + discipline + type. The upsert's row lock serializes
// concurrent uploads, so each gets its own number
export async function allocateSeq(projectId: string, disciplineCode: string, typeCode: string) {
  const [row] = await db
    .insert(drawingCounters)
    .values({ projectId, disciplineCode, typeCode, lastSeq: 1 })
    .onConflictDoUpdate({
      target: [drawingCounters.projectId, drawingCounters.disciplineCode, drawingCounters.typeCode],
      set: { lastSeq: sql`${drawingCounters.lastSeq} + 1` },
    })
    .returning({ seq: drawingCounters.lastSeq });
  return row.seq;
}

export async function insertDrawing(values: typeof drawings.$inferInsert) {
  const [row] = await db.insert(drawings).values(values).returning();
  return row;
}

export async function deleteDrawing(drawingId: string) {
  await db.delete(drawings).where(eq(drawings.id, drawingId));
}

export const revisionsOfDrawing = (drawingId: string) =>
  db
    .select({ id: revisions.id, revCode: revisions.revCode, status: revisions.status })
    .from(revisions)
    .where(eq(revisions.drawingId, drawingId));

// A file with the same content and kind on another revision of this drawing
export async function findDuplicate(
  drawingId: string,
  kind: string,
  sha256: string,
  exceptRevisionId?: string
) {
  const [row] = await db
    .select({ revCode: revisions.revCode })
    .from(files)
    .innerJoin(revisions, eq(revisions.id, files.revisionId))
    .where(
      and(
        eq(revisions.drawingId, drawingId),
        eq(files.kind, kind as "pdf"),
        eq(files.sha256, sha256),
        exceptRevisionId ? ne(revisions.id, exceptRevisionId) : undefined
      )
    )
    .limit(1);
  return row;
}

export async function insertRevision(values: typeof revisions.$inferInsert) {
  const [row] = await db.insert(revisions).values(values).returning();
  return row;
}

export async function updateRevision(id: string, values: Partial<typeof revisions.$inferInsert>) {
  await db.update(revisions).set(values).where(eq(revisions.id, id));
}

export async function deleteRevision(id: string) {
  await db.delete(revisions).where(eq(revisions.id, id));
}

export async function insertFiles(values: (typeof files.$inferInsert)[]) {
  if (values.length) await db.insert(files).values(values);
}

export const filesOfRevision = (revisionId: string) =>
  db.select().from(files).where(eq(files.revisionId, revisionId));

export async function deleteFiles(ids: string[]) {
  if (ids.length) await db.delete(files).where(inArray(files.id, ids));
}

export async function wasSubmitted(revisionId: string) {
  const [row] = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.revisionId, revisionId), eq(events.type, "revision.submitted")))
    .limit(1);
  return Boolean(row);
}
