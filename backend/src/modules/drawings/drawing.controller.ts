import type { Request, Response } from "express";
import { z } from "zod";
import { currentUser } from "../../middleware/auth.middleware";
import { projectAccess } from "../../middleware/project-access.middleware";
import {
  eventsQuerySchema,
  nextRevQuerySchema,
  registerQuerySchema,
  updateDrawingSchema,
} from "./drawing.schema";
import * as drawingService from "./drawing.service";

const idParams = z.object({ id: z.uuid() });

export async function register(req: Request, res: Response) {
  res.json(await drawingService.register(projectAccess(req), registerQuerySchema.parse(req.query)));
}

export async function get(req: Request, res: Response) {
  res.json(await drawingService.get(projectAccess(req), idParams.parse(req.params).id));
}

export async function update(req: Request, res: Response) {
  const input = updateDrawingSchema.parse(req.body);
  res.json(
    await drawingService.update(
      projectAccess(req),
      currentUser(req).id,
      idParams.parse(req.params).id,
      input
    )
  );
}

export async function events(req: Request, res: Response) {
  const { before, limit } = eventsQuerySchema.parse(req.query);
  res.json(
    await drawingService.events(projectAccess(req), idParams.parse(req.params).id, before, limit)
  );
}

export async function nextRev(req: Request, res: Response) {
  const { drawingId } = nextRevQuerySchema.parse(req.query);
  res.json(await drawingService.nextRev(projectAccess(req), drawingId));
}
