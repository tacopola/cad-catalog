import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "../../db";
import { events, revisions, users } from "../../db/schema";

export type EventInsert = typeof events.$inferInsert;

export async function insert(values: EventInsert) {
  const [row] = await db.insert(events).values(values).returning();
  return row;
}

// The drawing's events, newest first. Viewers only see events of revisions they can see
// (issued or superseded) and drawing-level ones without a revision
export async function forDrawing(
  drawingId: string,
  opts: { viewerOnly: boolean; before?: Date; limit: number }
) {
  return db
    .select({
      id: events.id,
      type: events.type,
      meta: events.meta,
      createdAt: events.createdAt,
      revisionId: events.revisionId,
      userName: users.name,
    })
    .from(events)
    .leftJoin(users, eq(users.id, events.userId))
    .leftJoin(revisions, eq(revisions.id, events.revisionId))
    .where(
      and(
        eq(events.drawingId, drawingId),
        opts.before ? lt(events.createdAt, opts.before) : undefined,
        opts.viewerOnly
          ? and(
              or(
                sql`${events.revisionId} is null and ${events.type} = 'drawing.updated'`,
                inArray(revisions.status, ["issued", "superseded"])
              ),
              // Internal workflow steps are staff-only
              inArray(events.type, [
                "revision.issued",
                "revision.superseded",
                "drawing.updated",
                "stamp.completed",
              ])
            )
          : undefined
      )
    )
    .orderBy(desc(events.createdAt))
    .limit(opts.limit);
}
