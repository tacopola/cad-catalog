import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db, savepoint } from "../../db";
import { disciplines, drawingTypes, parties, projects } from "../../db/schema";
import { AppError, badRequest, conflict, notFound } from "../../lib/errors";
import {
  CONSULTANT_NO_RE,
  CONSULTANT_REV_RE,
  displayName,
  inHouseNumber,
  LEVEL_RE,
  nextRevCode,
  normalize,
  REV_RE,
} from "../../lib/naming";
import { presignPut } from "../../lib/s3";
import { newToken } from "../../lib/session";
import * as eventService from "../events/event.service";
import { setProblem } from "../files/file-rules";
import * as revisionRepository from "./revision.repository";
import { type DeclaredUpload, type UploadItem, uploadItemSchema } from "./upload.schema";

const EXT: Record<DeclaredUpload["kind"], (name: string) => string> = {
  pdf: () => "pdf",
  dwg: (name) => (name.toLowerCase().endsWith(".dxf") ? "dxf" : "dwg"),
  xref_zip: () => "zip",
};

// Server-generated key. Never contains the user's filename
export const storageKey = (
  projectId: string,
  drawingId: string,
  revisionId: string,
  fileId: string,
  ext: string
) => `projects/${projectId}/drawings/${drawingId}/${revisionId}/${fileId}.${ext}`;

const KIND_LABEL = { pdf: "PDF", dwg: "DWG", xref_zip: "xref ZIP" } as const;

async function activeCode(
  table: typeof disciplines | typeof drawingTypes,
  code: string,
  label: string
) {
  const [row] = await db.select().from(table).where(eq(table.code, code));
  if (!row?.isActive) throw badRequest(`Unknown ${label} ${code}.`, "invalid_code");
}

export async function assertNoDuplicates(
  drawingId: string,
  uploads: DeclaredUpload[],
  exceptRevisionId?: string
) {
  for (const f of uploads) {
    const dup = await revisionRepository.findDuplicate(
      drawingId,
      f.kind,
      f.sha256,
      exceptRevisionId
    );
    if (dup)
      throw conflict(
        "duplicate_file",
        `This ${KIND_LABEL[f.kind]} is identical to the one in revision ${dup.revCode}.`
      );
  }
}

// File rows (pending) and a presigned PUT for each
export async function createFileRows(
  ctx: {
    projectId: string;
    drawingId: string;
    revisionId: string;
    drawingNo: string;
    revCode: string;
  },
  uploads: DeclaredUpload[]
) {
  const rows = uploads.map((f) => {
    const id = crypto.randomUUID();
    return {
      id,
      revisionId: ctx.revisionId,
      kind: f.kind,
      status: "pending" as const,
      s3Key: storageKey(
        ctx.projectId,
        ctx.drawingId,
        ctx.revisionId,
        id,
        EXT[f.kind](f.originalName)
      ),
      displayName: displayName(ctx.drawingNo, ctx.revCode, f.kind, f.originalName),
      originalName: f.originalName,
      sha256: f.sha256,
      sizeBytes: f.sizeBytes,
    };
  });
  await revisionRepository.insertFiles(rows);
  return Promise.all(
    rows.map(async (r) => {
      const { url, headers } = await presignPut(r.s3Key, r.sizeBytes, r.sha256);
      return { fileId: r.id, kind: r.kind, uploadUrl: url, headers };
    })
  );
}

async function resolveDrawing(
  projectId: string,
  projectCode: string,
  actorId: string,
  item: UploadItem
) {
  const t = item.target;
  if (t.kind === "existing") {
    const drawing = await revisionRepository.lockDrawing(t.drawingId, projectId);
    if (!drawing) throw notFound("Drawing not found in this project.");
    let revCode = item.revCode;
    if (!revCode) {
      if (drawing.origin === "consultant")
        throw badRequest(
          "Enter the revision exactly as printed on the title block.",
          "rev_required"
        );
      revCode = nextRevCode(
        (await revisionRepository.revisionsOfDrawing(drawing.id)).map((r) => r.revCode)
      );
    }
    return { drawing, revCode, newDrawing: false };
  }

  await activeCode(disciplines, t.disciplineCode, "discipline");
  if (t.origin === "in_house") {
    await activeCode(drawingTypes, t.typeCode, "drawing type");
    if (!LEVEL_RE.test(t.level))
      throw badRequest("Level: 1 to 4 letters or digits, e.g. L03, B1, RF.", "invalid_level");
    const seq = await revisionRepository.allocateSeq(projectId, t.disciplineCode, t.typeCode);
    const drawing = await revisionRepository.insertDrawing({
      projectId,
      drawingNo: inHouseNumber(projectCode, t.disciplineCode, t.typeCode, t.level, seq),
      title: t.title,
      origin: "in_house",
      disciplineCode: t.disciplineCode,
      typeCode: t.typeCode,
      level: t.level,
      createdBy: actorId,
    });
    return { drawing, revCode: item.revCode ?? "R0", newDrawing: true };
  }

  const [party] = await db.select().from(parties).where(eq(parties.id, t.partyId));
  if (!party?.isActive || party.type === "subcontractor")
    throw badRequest("Choose an active consultant or client.", "invalid_party");
  const drawingNo = normalize(t.drawingNo);
  if (!CONSULTANT_NO_RE.test(drawingNo))
    throw badRequest(
      "Drawing number: letters, digits, - _ . / and spaces, up to 60.",
      "invalid_number"
    );
  if (await revisionRepository.findDrawingByNo(projectId, drawingNo))
    throw conflict(
      "drawing_exists",
      `Drawing ${drawingNo} already exists. Upload a new revision of it instead.`
    );
  if (!item.revCode)
    throw badRequest("Enter the revision exactly as printed on the title block.", "rev_required");
  const drawing = await revisionRepository.insertDrawing({
    projectId,
    partyId: party.id,
    drawingNo,
    title: t.title,
    origin: "consultant",
    disciplineCode: t.disciplineCode,
    createdBy: actorId,
  });
  return { drawing, revCode: item.revCode, newDrawing: true };
}

async function startOne(projectId: string, projectCode: string, actorId: string, item: UploadItem) {
  const problem = setProblem(item.files);
  if (problem) throw badRequest(problem, "invalid_files");

  const { drawing, revCode, newDrawing } = await resolveDrawing(
    projectId,
    projectCode,
    actorId,
    item
  );
  const pattern = drawing.origin === "in_house" ? REV_RE : CONSULTANT_REV_RE;
  if (!pattern.test(revCode))
    throw badRequest(`Revision code ${revCode} is not valid.`, "invalid_rev");

  if (!newDrawing) {
    const existing = await revisionRepository.revisionsOfDrawing(drawing.id);
    const open = existing.find((r) => r.status === "draft" || r.status === "in_review");
    if (open)
      throw conflict(
        "open_revision",
        `Revision ${open.revCode} of ${drawing.drawingNo} is still open. Finish or discard it first.`
      );
    if (existing.some((r) => r.revCode === revCode))
      throw conflict("rev_exists", `${drawing.drawingNo} already has revision ${revCode}.`);
    await assertNoDuplicates(drawing.id, item.files);
  }

  const revision = await revisionRepository.insertRevision({
    drawingId: drawing.id,
    revCode,
    changeNote: item.changeNote,
    uploadedBy: actorId,
    // 128 bits, URL-safe. The only identifier the public QR page knows
    qrToken: newToken(16),
  });
  await eventService.record({
    projectId,
    drawingId: drawing.id,
    revisionId: revision.id,
    userId: actorId,
    type: "revision.created",
    meta: { drawingNo: drawing.drawingNo, revCode, newDrawing },
  });
  const uploads = await createFileRows(
    {
      projectId,
      drawingId: drawing.id,
      revisionId: revision.id,
      drawingNo: drawing.drawingNo,
      revCode,
    },
    item.files
  );
  return {
    drawingId: drawing.id,
    revisionId: revision.id,
    drawingNo: drawing.drawingNo,
    revCode,
    files: uploads,
  };
}

// Each item in its own savepoint: items succeed or fail independently
export async function start(projectId: string, actorId: string, items: unknown[]) {
  const [project] = await db
    .select({ code: projects.code })
    .from(projects)
    .where(eq(projects.id, projectId));
  const results = [];
  for (const raw of items) {
    const clientRef = String((raw as { clientRef?: unknown })?.clientRef ?? "");
    const parsed = uploadItemSchema.safeParse(raw);
    if (!parsed.success) {
      const message = [
        ...new Set(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`)),
      ].join("; ");
      results.push({ clientRef, ok: false as const, error: { code: "validation", message } });
      continue;
    }
    try {
      const done = await savepoint(() => startOne(projectId, project.code, actorId, parsed.data));
      results.push({ clientRef, ok: true as const, ...done });
    } catch (err) {
      // Two people registering the same number at once: the second hits the unique index
      if ((err as { cause?: { code?: string } }).cause?.code === "23505") {
        results.push({
          clientRef,
          ok: false as const,
          error: { code: "duplicate", message: "This drawing or revision already exists." },
        });
        continue;
      }
      if (!(err instanceof AppError)) throw err;
      results.push({
        clientRef,
        ok: false as const,
        error: { code: err.code, message: err.message },
      });
    }
  }
  return results;
}
