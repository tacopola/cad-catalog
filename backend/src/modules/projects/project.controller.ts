import type { Request, Response } from "express";
import { currentUser } from "../../middleware/auth.middleware";
import { projectAccess } from "../../middleware/project-access.middleware";
import {
  createProjectSchema,
  memberParams,
  putMemberSchema,
  updateProjectSchema,
} from "./project.schema";
import { z } from "zod";
import * as userRepository from "../users/user.repository";
import * as projectImageService from "./project-image.service";
import * as projectService from "./project.service";

export async function list(req: Request, res: Response) {
  res.json(await projectService.list(currentUser(req)));
}

export async function create(req: Request, res: Response) {
  const input = createProjectSchema.parse(req.body);
  res.status(201).json(await projectService.create(currentUser(req).id, input));
}

export async function get(req: Request, res: Response) {
  res.json(await projectService.get(projectAccess(req), currentUser(req).id));
}

export async function update(req: Request, res: Response) {
  const input = updateProjectSchema.parse(req.body);
  res.json(await projectService.update(projectAccess(req), currentUser(req).id, input));
}

export async function listMembers(req: Request, res: Response) {
  res.json(await projectService.listMembers(projectAccess(req).projectId));
}

export async function putMember(req: Request, res: Response) {
  const { userId } = memberParams.parse(req.params);
  const input = putMemberSchema.parse(req.body);
  res.json(await projectService.putMember(projectAccess(req), currentUser(req), userId, input));
}

export async function removeMember(req: Request, res: Response) {
  const { userId } = memberParams.parse(req.params);
  await projectService.removeMember(projectAccess(req), currentUser(req), userId);
  res.status(204).end();
}

export async function searchUsers(req: Request, res: Response) {
  const q = String(req.query.q ?? "")
    .trim()
    .slice(0, 100);
  res.json(await userRepository.search(q));
}

const imageStartSchema = z.object({
  contentType: z.string().max(100),
  sizeBytes: z.number().int().positive(),
  sha256: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .transform((v) => v.toLowerCase()),
});

export async function startImage(req: Request, res: Response) {
  res.json(
    await projectImageService.start(projectAccess(req).projectId, imageStartSchema.parse(req.body))
  );
}

export async function completeImage(req: Request, res: Response) {
  const { key } = z.object({ key: z.string().max(300) }).parse(req.body);
  await projectImageService.complete(projectAccess(req).projectId, currentUser(req).id, key);
  res.status(204).end();
}

export async function removeImage(req: Request, res: Response) {
  await projectImageService.remove(projectAccess(req).projectId, currentUser(req).id);
  res.status(204).end();
}

export async function image(req: Request, res: Response) {
  const url = await projectImageService.url(projectAccess(req).projectId);
  // The link inside is valid for an hour; let the browser reuse it for most of that
  res.set("Cache-Control", "private, max-age=3000");
  res.redirect(302, url);
}
