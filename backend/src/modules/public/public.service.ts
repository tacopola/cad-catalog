import { alias } from "drizzle-orm/pg-core";
import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { drawings, projectMembers, revisions } from "../../db/schema";
import { notFound } from "../../lib/errors";
import type { SessionUser } from "../auth/auth.service";
import * as eventService from "../events/event.service";

const latest = alias(revisions, "latest");

const STATE = { issued: "current", superseded: "superseded", void: "withdrawn" } as const;

// What the QR on a print resolves to. Only these fields, never titles, project names,
// file links or internal ids (except the drawing id, for a signed-in project member)
export async function check(token: string, viewer: SessionUser | null) {
  const [row] = await db
    .select({
      revisionId: revisions.id,
      status: revisions.status,
      revCode: revisions.revCode,
      issuedAt: revisions.issuedAt,
      drawingId: drawings.id,
      drawingNo: drawings.drawingNo,
      projectId: drawings.projectId,
      latestRevCode: latest.revCode,
      latestIssuedAt: latest.issuedAt,
    })
    .from(revisions)
    .innerJoin(drawings, eq(drawings.id, revisions.drawingId))
    .leftJoin(latest, eq(latest.id, drawings.currentRevisionId))
    .where(eq(revisions.qrToken, token));
  // Never issued (draft, in review, or voided before issue): same answer as unknown
  if (!row || !row.issuedAt || !(row.status in STATE))
    throw notFound("This code is not recognised.");
  const state = STATE[row.status as keyof typeof STATE];

  await eventService.record({
    projectId: row.projectId,
    drawingId: row.drawingId,
    revisionId: row.revisionId,
    userId: null,
    type: "qr.checked",
    meta: { drawingNo: row.drawingNo, revCode: row.revCode, state },
  });

  let drawingId: string | undefined;
  if (viewer) {
    const [member] = await db
      .select({ role: projectMembers.role })
      .from(projectMembers)
      .where(
        and(eq(projectMembers.projectId, row.projectId), eq(projectMembers.userId, viewer.id))
      );
    if (member || viewer.isAdmin) drawingId = row.drawingId;
  }

  return {
    drawingNo: row.drawingNo,
    revCode: row.revCode,
    state,
    issuedAt: row.issuedAt,
    // When superseded: the revision now current, or null if none is (it was withdrawn)
    ...(state === "superseded"
      ? { latestRevCode: row.latestRevCode ?? null, latestIssuedAt: row.latestIssuedAt ?? null }
      : {}),
    ...(drawingId ? { drawingId } : {}),
  };
}
