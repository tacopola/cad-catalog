import { eq } from "drizzle-orm";
import { db } from "../../db";
import { disciplines, drawingTypes } from "../../db/schema";
import { badRequest, notFound } from "../../lib/errors";
import { nextRevCode } from "../../lib/naming";
import { atLeast } from "../../lib/roles";
import type { ProjectAccess } from "../../middleware/project-access.middleware";
import { describeEvent } from "../events/describe";
import * as eventRepository from "../events/event.repository";
import * as eventService from "../events/event.service";
import * as drawingRepository from "./drawing.repository";
import type { RegisterQuery, UpdateDrawingInput } from "./drawing.schema";

// Viewers see issued and superseded revisions only, everywhere
export const visibleStatuses = (access: ProjectAccess) =>
  atLeast(access.role, "uploader") ? undefined : ["issued", "superseded"];

export function register(access: ProjectAccess, query: RegisterQuery) {
  // Viewers always get the current set
  const view = access.role === "viewer" ? "current" : query.view;
  return drawingRepository.register(access.projectId, { ...query, view });
}

export async function get(access: ProjectAccess, drawingId: string) {
  const row = await drawingRepository.findById(drawingId);
  if (!row) throw notFound();
  const statuses = visibleStatuses(access);
  const revisions = await drawingRepository.revisionsOf(drawingId, statuses);
  // A viewer must not learn that a draft-only drawing exists
  if (statuses && !revisions.length) throw notFound();
  const files = await drawingRepository.filesOf(revisions.map((r) => r.id));
  const staff = atLeast(access.role, "uploader");
  return {
    ...row.drawing,
    partyName: row.partyName,
    disciplineName: row.disciplineName,
    typeName: row.typeName,
    project: { ...row.project, role: access.role },
    revisions: revisions.map((r) => ({
      ...r,
      files: files
        .filter((f) => f.revisionId === r.id)
        // Viewers download the stamped copy through the PDF's link; they never see
        // pending or rejected uploads or the original's name
        .filter((f) => staff || (f.status === "uploaded" && f.kind !== "pdf_stamped"))
        .map(({ revisionId: _r, originalName, rejectReason, ...f }) =>
          staff ? { ...f, originalName, rejectReason } : f
        ),
    })),
  };
}

async function assertCode(
  table: typeof disciplines | typeof drawingTypes,
  code: string,
  label: string
) {
  const [row] = await db.select().from(table).where(eq(table.code, code));
  if (!row || !row.isActive) throw badRequest(`Unknown ${label} code ${code}.`);
}

// The drawing number never changes: it is the drawing's identity on site
export async function update(
  access: ProjectAccess,
  actorId: string,
  drawingId: string,
  input: UpdateDrawingInput
) {
  const row = await drawingRepository.findById(drawingId);
  if (!row) throw notFound();
  if (input.disciplineCode) await assertCode(disciplines, input.disciplineCode, "discipline");
  const inHouse = row.drawing.origin === "in_house";
  if (!inHouse && (input.typeCode || input.level))
    throw badRequest("Consultant drawings have no type or level.");
  if (input.typeCode) await assertCode(drawingTypes, input.typeCode, "drawing type");
  const drawing = await drawingRepository.update(drawingId, input);
  await eventService.record({
    projectId: access.projectId,
    drawingId,
    userId: actorId,
    type: "drawing.updated",
    meta: { drawingNo: row.drawing.drawingNo, changes: input },
  });
  return drawing;
}

export async function events(
  access: ProjectAccess,
  drawingId: string,
  before: string | undefined,
  limit: number
) {
  const rows = await eventRepository.forDrawing(drawingId, {
    viewerOnly: access.role === "viewer",
    before: before ? new Date(before) : undefined,
    limit,
  });
  return rows.map((e) => ({
    id: e.id,
    type: e.type,
    createdAt: e.createdAt,
    userName: e.userName,
    text: describeEvent(e),
  }));
}

// In-house: the next R<n>. Consultant: no suggestion, the code comes off the title block
export async function nextRev(access: ProjectAccess, drawingId: string) {
  const row = await drawingRepository.findById(drawingId);
  if (!row || row.drawing.projectId !== access.projectId) throw notFound();
  if (row.drawing.origin !== "in_house") return { revCode: null };
  return { revCode: nextRevCode(await drawingRepository.revCodes(drawingId)) };
}
