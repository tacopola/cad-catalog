import { badRequest, conflict, forbidden, notFound } from "../../lib/errors";
import type { ProjectAccess } from "../../middleware/project-access.middleware";
import * as eventService from "../events/event.service";
import { fileProblem } from "../files/file-rules";
import * as revisionRepository from "./revision.repository";
import type { DeclaredUpload } from "./upload.schema";
import { assertNoDuplicates, createFileRows } from "./upload.service";

type Row = NonNullable<Awaited<ReturnType<typeof revisionRepository.findWithDrawing>>>;

// A draft is editable by its uploader or a controller. Everything else is locked
export async function editableDraft(
  access: ProjectAccess,
  actorId: string,
  revisionId: string
): Promise<Row> {
  const row = await revisionRepository.findWithDrawing(revisionId);
  if (!row) throw notFound();
  if (row.revision.uploadedBy !== actorId && access.role !== "controller")
    throw forbidden("Only the uploader or a document controller can change this draft.");
  if (row.revision.status !== "draft") throw conflict("bad_state", "Only a draft can be changed.");
  return row;
}

const names = (row: Row) => ({ drawingNo: row.drawing.drawingNo, revCode: row.revision.revCode });

async function recordUpdate(access: ProjectAccess, actorId: string, row: Row, change: string) {
  await eventService.record({
    projectId: access.projectId,
    drawingId: row.drawing.id,
    revisionId: row.revision.id,
    userId: actorId,
    type: "revision.updated",
    meta: { ...names(row), change },
  });
}

export async function updateNote(
  access: ProjectAccess,
  actorId: string,
  revisionId: string,
  changeNote: string
) {
  const row = await editableDraft(access, actorId, revisionId);
  await revisionRepository.updateRevision(revisionId, { changeNote });
  await recordUpdate(access, actorId, row, "change note");
  return { changeNote };
}

// Adds a file, or replaces the one of the same kind (the old object stays in the bucket)
export async function addFile(
  access: ProjectAccess,
  actorId: string,
  revisionId: string,
  file: DeclaredUpload
) {
  const row = await editableDraft(access, actorId, revisionId);
  const current = await revisionRepository.filesOfRevision(revisionId);
  // Replacing keeps at most one file per kind, so only this file's own rules apply
  const replaced = current.filter((f) => f.kind === file.kind);
  const problem = fileProblem(file);
  if (problem) throw badRequest(problem, "invalid_files");
  await assertNoDuplicates(row.drawing.id, [file], revisionId);
  await revisionRepository.deleteFiles(replaced.map((f) => f.id));
  const [upload] = await createFileRows(
    { projectId: access.projectId, drawingId: row.drawing.id, revisionId, ...names(row) },
    [file]
  );
  await recordUpdate(
    access,
    actorId,
    row,
    `${replaced.length ? "replaced" : "added"} ${file.kind}`
  );
  return upload;
}

export async function removeFile(
  access: ProjectAccess,
  actorId: string,
  revisionId: string,
  fileId: string
) {
  const row = await editableDraft(access, actorId, revisionId);
  const file = (await revisionRepository.filesOfRevision(revisionId)).find((f) => f.id === fileId);
  if (!file) throw notFound("File not found on this draft.");
  await revisionRepository.deleteFiles([fileId]);
  await recordUpdate(access, actorId, row, `removed ${file.kind}`);
}

// Hard-deletes a never-submitted draft and its file rows (storage objects stay).
// If it was the drawing's only revision, the drawing goes too
export async function discard(projectId: string, actorId: string | null, row: Row) {
  if (row.revision.status !== "draft" || (await revisionRepository.wasSubmitted(row.revision.id)))
    throw conflict("bad_state", "Only a draft that was never sent for review can be discarded.");
  await revisionRepository.deleteRevision(row.revision.id);
  const remaining = await revisionRepository.revisionsOfDrawing(row.drawing.id);
  if (!remaining.length) await revisionRepository.deleteDrawing(row.drawing.id);
  await eventService.record({
    projectId,
    drawingId: remaining.length ? row.drawing.id : null,
    revisionId: null,
    userId: actorId,
    type: "revision.discarded",
    meta: {
      ...names(row),
      discardedRevisionId: row.revision.id,
      drawingDeleted: !remaining.length,
    },
  });
  return { drawingDeleted: !remaining.length };
}

export async function discardDraft(access: ProjectAccess, actorId: string, revisionId: string) {
  const row = await editableDraft(access, actorId, revisionId);
  return discard(access.projectId, actorId, row);
}
