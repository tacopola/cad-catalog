import { PDFDocument } from "pdf-lib";
import { conflict, forbidden, notFound } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { head, presignGet, readBytes } from "../../lib/s3";
import { enqueue, QUEUES } from "../../jobs/boss";
import type { ProjectAccess } from "../../middleware/project-access.middleware";
import * as eventService from "../events/event.service";
import * as fileRepository from "./file.repository";
import { signatureOk, type UploadKind } from "./file-rules";

type Row = NonNullable<Awaited<ReturnType<typeof fileRepository.findWithRevision>>>;

async function reject(row: Row, projectId: string, userId: string | null, reason: string) {
  await fileRepository.update(row.file.id, { status: "rejected", rejectReason: reason });
  await eventService.record({
    projectId,
    drawingId: row.drawing.id,
    revisionId: row.revision.id,
    userId,
    type: "file.rejected",
    meta: {
      drawingNo: row.drawing.drawingNo,
      revCode: row.revision.revCode,
      kind: row.file.kind,
      reason,
    },
  });
  return { fileId: row.file.id, status: "rejected" as const, rejectReason: reason };
}

// The browser finished its PUT. Confirms size, checksum and file signature in storage
export async function complete(access: ProjectAccess, actorId: string, fileId: string) {
  const row = await fileRepository.findWithRevision(fileId);
  if (!row) throw notFound();
  if (row.revision.uploadedBy !== actorId && access.role !== "controller")
    throw forbidden("Only the uploader or a document controller can complete this upload.");
  if (row.file.status === "uploaded") return { fileId, status: "uploaded" as const };
  if (row.file.status === "rejected")
    throw conflict("file_rejected", row.file.rejectReason ?? "This file was rejected.");
  if (row.revision.status !== "draft")
    throw conflict("bad_state", "Only a draft's files can be uploaded.");

  const stored = await head(row.file.s3Key);
  if (!stored)
    throw conflict("not_uploaded", "The file has not reached storage yet. Upload it again.");
  if (stored.sizeBytes !== row.file.sizeBytes)
    return reject(row, access.projectId, actorId, "The uploaded size does not match the file.");
  if (stored.sha256 !== row.file.sha256)
    return reject(
      row,
      access.projectId,
      actorId,
      "The uploaded content does not match its checksum."
    );
  const first = await readBytes(row.file.s3Key, "bytes=0-7");
  if (!signatureOk(row.file.kind as UploadKind, row.file.originalName, first))
    return reject(
      row,
      access.projectId,
      actorId,
      `This is not a valid ${row.file.kind === "xref_zip" ? "ZIP" : row.file.kind.toUpperCase()} file.`
    );

  await fileRepository.update(fileId, { status: "uploaded" });
  await eventService.record({
    projectId: access.projectId,
    drawingId: row.drawing.id,
    revisionId: row.revision.id,
    userId: actorId,
    type: "file.uploaded",
    meta: { drawingNo: row.drawing.drawingNo, revCode: row.revision.revCode, kind: row.file.kind },
  });
  if (row.file.kind === "pdf") await enqueue(QUEUES.pdfValidate, { fileId });
  return { fileId, status: "uploaded" as const };
}

// Job: reject PDFs that are encrypted or can't be parsed (they couldn't be stamped)
export async function validatePdf(fileId: string) {
  const row = await fileRepository.findWithRevision(fileId);
  if (!row || row.file.kind !== "pdf" || row.file.status !== "uploaded") return;
  try {
    await PDFDocument.load(await readBytes(row.file.s3Key), { updateMetadata: false });
  } catch (err) {
    const encrypted =
      (err as Error).name === "EncryptedPDFError" ||
      /encrypt/i.test(String((err as Error).message));
    logger.info({ fileId, encrypted }, "PDF rejected");
    await reject(
      row,
      row.drawing.projectId,
      null,
      encrypted
        ? "The PDF is password-protected or encrypted. Upload an unprotected PDF."
        : "The PDF could not be read. Export it again and upload the new file."
    );
  }
}

const VIEWER_STATUSES = ["issued", "superseded"];

// A 60-second link to the file. Viewers get the stamped copy, never the original PDF
export async function download(
  access: ProjectAccess,
  actorId: string,
  fileId: string,
  inline: boolean
) {
  const row = await fileRepository.findWithRevision(fileId);
  if (!row) throw notFound();
  const viewer = access.role === "viewer";
  if (viewer && !VIEWER_STATUSES.includes(row.revision.status)) throw notFound();
  if (row.file.status !== "uploaded")
    throw conflict("file_not_ready", "This file is not available.");

  let target = row.file;
  if (target.kind === "pdf_stamped" || (viewer && target.kind === "pdf")) {
    const stamped = await fileRepository.findKind(row.revision.id, "pdf_stamped");
    if (row.revision.stampStatus !== "done" || !stamped)
      throw conflict("stamp_pending", "The stamped PDF is being prepared. Try again in a minute.");
    target = stamped;
  }

  await eventService.record({
    projectId: access.projectId,
    drawingId: row.drawing.id,
    revisionId: row.revision.id,
    userId: actorId,
    type: "file.downloaded",
    meta: {
      drawingNo: row.drawing.drawingNo,
      revCode: row.revision.revCode,
      kind: target.kind,
      inline,
    },
  });
  return presignGet(target.s3Key, target.displayName, inline);
}
