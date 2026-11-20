import crypto from "node:crypto";
import { and, asc, eq, gt, isNotNull } from "drizzle-orm";
import { env } from "../../config/env";
import { db } from "../../db";
import { revisions } from "../../db/schema";
import { putBytes, readBytes } from "../../lib/s3";
import { stampDate, stampPdf, type StampData } from "../../lib/stamp";
import * as eventService from "../events/event.service";
import * as fileRepository from "../files/file.repository";
import * as notificationService from "../notifications/notification.service";
import * as revisionRepository from "./revision.repository";
import { storageKey } from "./upload.service";

// The revision that replaced this one (the next one issued on the same drawing)
async function supersededBy(drawingId: string, issuedAt: Date) {
  const [row] = await db
    .select({ revCode: revisions.revCode, issuedAt: revisions.issuedAt })
    .from(revisions)
    .where(
      and(
        eq(revisions.drawingId, drawingId),
        isNotNull(revisions.issuedAt),
        gt(revisions.issuedAt, issuedAt)
      )
    )
    .orderBy(asc(revisions.issuedAt))
    .limit(1);
  return row;
}

// Job: draw the stamp on every page of the original PDF and store it as the revision's
// pdf_stamped file (same key each time; bucket versioning keeps older copies).
// Idempotent. If the revision changed status while this ran, it stays pending: the job
// queued by that change stamps it again with the right mark
export async function stampRevision(revisionId: string) {
  const row = await revisionRepository.findWithDrawing(revisionId);
  if (!row || row.revision.stampStatus !== "pending" || !row.revision.issuedAt) return;
  const { revision, drawing, project } = row;
  const statusAtStart = revision.status;

  const original = await fileRepository.findKind(revisionId, "pdf");
  if (!original) throw new Error("The revision has no uploaded PDF.");

  let mark: StampData["mark"];
  if (statusAtStart === "superseded") {
    const by = await supersededBy(drawing.id, revision.issuedAt!);
    mark = {
      kind: "superseded",
      byRev: by?.revCode ?? "A NEWER REVISION",
      onDate: by?.issuedAt ? stampDate(by.issuedAt, env.APP_TIMEZONE) : "",
    };
  } else if (statusAtStart === "void") {
    mark = { kind: "withdrawn" };
  }

  const bytes = await stampPdf(await readBytes(original.s3Key), {
    drawingNo: drawing.drawingNo,
    revCode: revision.revCode,
    issuedDate: stampDate(revision.issuedAt!, env.APP_TIMEZONE),
    qrUrl: `${env.APP_URL}/check/${revision.qrToken}`,
    corner: project.stampPosition,
    mark,
  });

  // Never overwrites the original: the stamped copy has its own key
  let stamped = await fileRepository.findKind(revisionId, "pdf_stamped");
  if (!stamped) {
    const id = crypto.randomUUID();
    stamped = await fileRepository.insert({
      id,
      revisionId,
      kind: "pdf_stamped",
      status: "uploaded",
      s3Key: storageKey(project.id, drawing.id, revisionId, id, "pdf"),
      displayName: original.displayName,
      originalName: original.displayName,
      sha256: null,
      sizeBytes: bytes.length,
    });
  } else {
    await fileRepository.update(stamped.id, { sizeBytes: bytes.length });
  }
  await putBytes(stamped.s3Key, bytes, "application/pdf");

  const [done] = await db
    .update(revisions)
    .set({ stampStatus: "done" })
    .where(
      and(
        eq(revisions.id, revisionId),
        eq(revisions.status, statusAtStart),
        eq(revisions.stampStatus, "pending")
      )
    )
    .returning({ id: revisions.id });
  if (done) {
    await eventService.record({
      projectId: project.id,
      drawingId: drawing.id,
      revisionId,
      userId: null,
      type: "stamp.completed",
      meta: { drawingNo: drawing.drawingNo, revCode: revision.revCode, mark: mark?.kind ?? null },
    });
  }
}

// After the last attempt: flag it, tell the controllers. The revision stays issued
export async function stampFailed(revisionId: string, error: string) {
  const row = await revisionRepository.findWithDrawing(revisionId);
  if (!row || row.revision.stampStatus !== "pending") return;
  await revisionRepository.updateRevision(revisionId, { stampStatus: "failed" });
  const event = await eventService.record({
    projectId: row.project.id,
    drawingId: row.drawing.id,
    revisionId,
    userId: null,
    type: "stamp.failed",
    meta: {
      drawingNo: row.drawing.drawingNo,
      revCode: row.revision.revCode,
      error: error.slice(0, 300),
    },
  });
  await notificationService.enqueueForEvent(event.id);
}
