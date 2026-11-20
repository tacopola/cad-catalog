import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import type { Role } from "../db/schema";
import { conflict, forbidden, notFound } from "../lib/errors";
import { atLeast } from "../lib/roles";
import * as projectRepository from "../modules/projects/project.repository";
import { currentUser } from "./auth.middleware";

export type ResourceKind = "project" | "drawing" | "revision" | "file";

export interface ProjectAccess {
  projectId: string;
  projectStatus: "active" | "completed" | "archived";
  // Effective role: admins count as controller on every project
  role: Role;
  isAdmin: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      // Set by requireProjectRole
      access?: ProjectAccess;
    }
  }
}

const uuid = z.uuid();

// Resolves the project from the route's :id (directly, or through the drawing, revision
// or file), loads the caller's membership and checks the minimum role.
// Not a member, or no such record: 404, so other projects' records aren't revealed.
// State-changing requests also need the project to be active (allowClosed opts out)
export function requireProjectRole(
  min: Role,
  from: ResourceKind = "project",
  opts: { allowClosed?: boolean } = {}
) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const user = currentUser(req);
    const id = uuid.safeParse(req.params.id);
    if (!id.success) throw notFound();
    const found = await projectRepository.accessFor(from, id.data, user.id);
    if (!found || (!found.role && !user.isAdmin)) throw notFound();
    const role: Role = user.isAdmin ? "controller" : found.role!;
    if (!atLeast(role, min)) throw forbidden();
    if (req.method !== "GET" && found.status !== "active" && !opts.allowClosed)
      throw conflict("project_closed", "This project is read-only.");
    req.access = {
      projectId: found.projectId,
      projectStatus: found.status,
      role,
      isAdmin: user.isAdmin,
    };
    next();
  };
}

export function projectAccess(req: Request): ProjectAccess {
  if (!req.access) throw new Error("requireProjectRole must run first");
  return req.access;
}
