import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../../db";
import {
  drawings,
  events,
  notifications,
  projectMembers,
  projects,
  revisions,
  users,
} from "../../db/schema";

export async function findEvent(eventId: string) {
  const [row] = await db
    .select({ event: events, uploadedBy: revisions.uploadedBy, issuedAt: revisions.issuedAt })
    .from(events)
    .leftJoin(revisions, eq(revisions.id, events.revisionId))
    .where(eq(events.id, eventId));
  return row;
}

export const membersOf = (projectId: string) =>
  db
    .select({
      userId: projectMembers.userId,
      role: projectMembers.role,
      notify: projectMembers.notify,
      isActive: users.isActive,
    })
    .from(projectMembers)
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(eq(projectMembers.projectId, projectId));

// Safe to retry: one row per user per event
export async function insertMany(values: (typeof notifications.$inferInsert)[]) {
  if (values.length) await db.insert(notifications).values(values).onConflictDoNothing();
}

const uploader = alias(users, "uploader");
const actor = alias(users, "actor");

export const pending = () =>
  db
    .select({
      id: notifications.id,
      userId: notifications.userId,
      projectId: notifications.projectId,
      kind: notifications.kind,
      attempts: notifications.attempts,
      createdAt: notifications.createdAt,
      email: users.email,
      recipientName: users.name,
      userActive: users.isActive,
      projectCode: projects.code,
      projectName: projects.name,
      uploaderName: uploader.name,
      actorName: actor.name,
      meta: events.meta,
      drawingId: events.drawingId,
      title: drawings.title,
      changeNote: revisions.changeNote,
    })
    .from(notifications)
    .innerJoin(users, eq(users.id, notifications.userId))
    .innerJoin(projects, eq(projects.id, notifications.projectId))
    .innerJoin(events, eq(events.id, notifications.eventId))
    .leftJoin(drawings, eq(drawings.id, events.drawingId))
    .leftJoin(revisions, eq(revisions.id, events.revisionId))
    .leftJoin(uploader, eq(uploader.id, revisions.uploadedBy))
    .leftJoin(actor, eq(actor.id, events.userId))
    .where(eq(notifications.status, "pending"))
    .orderBy(asc(notifications.createdAt))
    .limit(2000);

export async function markSent(ids: string[]) {
  await db
    .update(notifications)
    .set({ status: "sent", sentAt: new Date() })
    .where(inArray(notifications.id, ids));
}

// After the third failed attempt the rows are given up on
export async function markFailedAttempt(ids: string[], error: string, maxAttempts: number) {
  await db
    .update(notifications)
    .set({
      attempts: sql`${notifications.attempts} + 1`,
      lastError: error.slice(0, 500),
      status: sql`case when ${notifications.attempts} + 1 >= ${maxAttempts} then 'failed'::notification_status else 'pending'::notification_status end`,
    })
    .where(and(inArray(notifications.id, ids), eq(notifications.status, "pending")));
}

export async function markSkipped(ids: string[], reason: string) {
  await db
    .update(notifications)
    .set({ status: "failed", lastError: reason })
    .where(inArray(notifications.id, ids));
}
