import type { Request, Response } from "express";
import { z } from "zod";
import { currentUser } from "../../middleware/auth.middleware";
import { projectAccess } from "../../middleware/project-access.middleware";
import * as draftService from "./draft.service";
import { changeNote, declaredFileSchema, startUploadsSchema } from "./upload.schema";
import * as uploadService from "./upload.service";
import * as workflowService from "./workflow.service";

const idParams = z.object({ id: z.uuid() });
const fileParams = z.object({ id: z.uuid(), fileId: z.uuid() });
const action = z.enum(["submit", "return", "issue", "void"]);
const note = z.string().trim().max(1000).optional();

export async function startUploads(req: Request, res: Response) {
  const { items } = startUploadsSchema.parse(req.body);
  res.json({
    items: await uploadService.start(projectAccess(req).projectId, currentUser(req).id, items),
  });
}

export async function updateDraft(req: Request, res: Response) {
  const body = z.object({ changeNote }).parse(req.body);
  res.json(
    await draftService.updateNote(
      projectAccess(req),
      currentUser(req).id,
      idParams.parse(req.params).id,
      body.changeNote
    )
  );
}

export async function addFile(req: Request, res: Response) {
  const file = declaredFileSchema.parse(req.body);
  res.json(
    await draftService.addFile(
      projectAccess(req),
      currentUser(req).id,
      idParams.parse(req.params).id,
      file
    )
  );
}

export async function removeFile(req: Request, res: Response) {
  const { id, fileId } = fileParams.parse(req.params);
  await draftService.removeFile(projectAccess(req), currentUser(req).id, id, fileId);
  res.status(204).end();
}

export async function discard(req: Request, res: Response) {
  res.json(
    await draftService.discardDraft(
      projectAccess(req),
      currentUser(req).id,
      idParams.parse(req.params).id
    )
  );
}

export async function transition(req: Request, res: Response) {
  const body = z.object({ action, note }).parse(req.body);
  const r = await workflowService.transition(
    currentUser(req).id,
    idParams.parse(req.params).id,
    body.action,
    body.note
  );
  res.json({
    revisionId: r.revisionId,
    drawingId: r.drawingId,
    from: r.from,
    status: r.to,
    supersededRevisionId: r.supersededRevisionId,
  });
}

export async function transitionBatch(req: Request, res: Response) {
  const body = z
    .object({ revisionIds: z.array(z.uuid()).min(1).max(50), action, note })
    .parse(req.body);
  res.json({
    results: await workflowService.transitionBatch(
      currentUser(req),
      [...new Set(body.revisionIds)],
      body.action,
      body.note
    ),
  });
}

export async function restamp(req: Request, res: Response) {
  res.json(await workflowService.restamp(idParams.parse(req.params).id));
}

export async function reviews(req: Request, res: Response) {
  res.json(await workflowService.reviews(currentUser(req)));
}
