import type { Request, Response } from "express";
import { z } from "zod";
import { currentUser } from "../../middleware/auth.middleware";
import { projectAccess } from "../../middleware/project-access.middleware";
import * as fileService from "./file.service";

const idParams = z.object({ id: z.uuid() });

export async function complete(req: Request, res: Response) {
  res.json(
    await fileService.complete(
      projectAccess(req),
      currentUser(req).id,
      idParams.parse(req.params).id
    )
  );
}

export async function download(req: Request, res: Response) {
  const inline = req.query.inline === "1";
  const url = await fileService.download(
    projectAccess(req),
    currentUser(req).id,
    idParams.parse(req.params).id,
    inline
  );
  res.set("Cache-Control", "no-store");
  res.redirect(302, url);
}
