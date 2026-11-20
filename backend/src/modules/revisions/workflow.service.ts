import { alias } from "drizzle-orm/pg-core";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, savepoint } from "../../db";
import { drawings, events, projectMembers, projects, revisions, users } from "../../db/schema";
import { conflict, notFound } from "../../lib/errors";
import { enqueue, QUEUES } from "../../jobs/boss";
import type { SessionUser } from "../auth/auth.service";
import * as notificationService from "../notifications/notification.service";
import * as projectRepository from "../projects/project.repository";
import { type Action, TransitionError, transitionRevision } from "./transitions";
import * as revisionRepository from "./revision.repository";

export const queueStamp = (revisionId: string) => enqueue(QUEUES.stamp, { revisionId });

// The status change and its event, then (still in this transaction) the stamp jobs and
// the email outbox rows. Jobs only become visible to workers when the request commits
export async function transition(
  actorId: string,
  revisionId: string,
  action: Action,
  note?: string
) {
  const result = await transitionRevision(db, { revisionId, actorId, action, note });
  for (const id of result.stampRevisionIds) await queueStamp(id);
  await notificationService.enqueueForEvent(result.eventId);
  return result;
}

// Up to 50 revisions, each in its own savepoint: one failure never affects the others.
// A revision in a project the user can't reach reads as not found
export async function transitionBatch(
  actor: SessionUser,
  revisionIds: string[],
  action: Action,
  note?: string
) {
  const results = [];
  for (const revisionId of revisionIds) {
    try {
      const access = await projectRepository.accessFor("revision", revisionId, actor.id);
      if (!access || (!access.role && !actor.isAdmin))
        throw new TransitionError("not_found", "Revision not found.");
      const r = await savepoint(() => transition(actor.id, revisionId, action, note));
      results.push({
        revisionId,
        ok: true as const,
        status: r.to,
        drawingNo: r.drawingNo,
        revCode: r.revCode,
      });
    } catch (err) {
      if (!(err instanceof TransitionError)) throw err;
      results.push({
        revisionId,
        ok: false as const,
        error: { code: err.code, message: err.message },
      });
    }
  }
  return results;
}

// After a stamping failure, a controller queues it again
export async function restamp(revisionId: string) {
  const row = await revisionRepository.findWithDrawing(revisionId);
  if (!row) throw notFound();
  if (!row.revision.stampStatus)
    throw conflict("not_issued", "Only an issued revision has a stamp.");
  if (row.revision.stampStatus === "pending")
    throw conflict("stamp_pending", "Stamping is already queued.");
  await revisionRepository.updateRevision(revisionId, { stampStatus: "pending" });
  await queueStamp(revisionId);
  return { stampStatus: "pending" as const };
}

const uploader = alias(users, "uploader");

// Revisions in review on projects where the user approves (every project, for admins)
export function reviews(user: SessionUser) {
  const submittedAt = sql<Date>`(select max(${events.createdAt}) from ${events}
    where ${events.revisionId} = ${revisions.id} and ${events.type} = 'revision.submitted')`.mapWith(
    (v) => new Date(v)
  );
  return db
    .select({
      revisionId: revisions.id,
      revCode: revisions.revCode,
      changeNote: revisions.changeNote,
      uploadedBy: revisions.uploadedBy,
      uploaderName: uploader.name,
      submittedAt,
      drawingId: drawings.id,
      drawingNo: drawings.drawingNo,
      title: drawings.title,
      origin: drawings.origin,
      projectId: projects.id,
      projectCode: projects.code,
      projectName: projects.name,
      allowSelfApproval: projects.allowSelfApproval,
    })
    .from(revisions)
    .innerJoin(drawings, eq(drawings.id, revisions.drawingId))
    .innerJoin(projects, eq(projects.id, drawings.projectId))
    .innerJoin(uploader, eq(uploader.id, revisions.uploadedBy))
    .leftJoin(
      projectMembers,
      and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, user.id))
    )
    .where(
      and(
        eq(revisions.status, "in_review"),
        eq(projects.status, "active"),
        user.isAdmin
          ? undefined
          : and(
              isNotNull(projectMembers.role),
              inArray(projectMembers.role, ["approver", "controller"])
            )
      )
    )
    .orderBy(desc(submittedAt));
}
