import type { Request, Response } from "express";
import { z } from "zod";
import { currentUser } from "../../middleware/auth.middleware";
import { createUserSchema, updateUserSchema } from "./user.schema";
import * as userService from "./user.service";

const idParams = z.object({ id: z.uuid() });

export async function list(_req: Request, res: Response) {
  res.json(await userService.list());
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await userService.create(createUserSchema.parse(req.body)));
}

export async function update(req: Request, res: Response) {
  const { id } = idParams.parse(req.params);
  res.json(await userService.update(currentUser(req).id, id, updateUserSchema.parse(req.body)));
}

export async function resendInvite(req: Request, res: Response) {
  res.json(await userService.resendInvite(idParams.parse(req.params).id));
}

export async function sendPasswordReset(req: Request, res: Response) {
  res.json(await userService.sendPasswordReset(idParams.parse(req.params).id));
}
