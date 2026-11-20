import { conflict, forbidden, notFound } from "../../lib/errors";
import type { ProjectAccess } from "../../middleware/project-access.middleware";
import type { SessionUser } from "../auth/auth.service";
import * as eventService from "../events/event.service";
import * as userRepository from "../users/user.repository";
import * as projectRepository from "./project.repository";
import type { PutMemberInput, UpdateProjectInput } from "./project.schema";

// The picture's URL on this API, never the storage key. The key's start busts the
// browser cache when the picture changes
export const withImage = <T extends { id: string; imageKey: string | null }>({
  imageKey,
  ...p
}: T) => ({
  ...p,
  imageUrl: imageKey
    ? `/api/projects/${p.id}/image?v=${imageKey.split("/").pop()!.slice(0, 8)}`
    : null,
});

export async function list(user: SessionUser) {
  const rows = await projectRepository.listForUser(user.id, user.isAdmin);
  return rows.map(({ allCount, currentCount, ...p }) => {
    const role = user.isAdmin ? "controller" : p.role;
    return withImage({ ...p, role, drawingCount: role === "viewer" ? currentCount : allCount });
  });
}

export async function create(actorId: string, input: { code: string; name: string }) {
  if (await projectRepository.findByCode(input.code))
    throw conflict("duplicate", "A project with this code already exists.");
  const project = await projectRepository.create(input);
  await eventService.record({
    projectId: project.id,
    userId: actorId,
    type: "project.updated",
    meta: { created: true, code: project.code },
  });
  return withImage(project);
}

export async function get(access: ProjectAccess, userId: string) {
  const project = await projectRepository.findById(access.projectId);
  if (!project) throw notFound();
  const membership = await projectRepository.findMember(access.projectId, userId);
  return withImage({
    ...project,
    role: access.role,
    isMember: Boolean(membership),
    notify: membership?.notify ?? false,
  });
}

// Name and status: admin. Self-approval and stamp position: controller.
// A closed project only accepts an admin changing its status
export async function update(access: ProjectAccess, actorId: string, input: UpdateProjectInput) {
  const adminFields = input.name !== undefined || input.status !== undefined;
  if (adminFields && !access.isAdmin)
    throw forbidden("Only an admin can rename or close a project.");
  const settings = input.allowSelfApproval !== undefined || input.stampPosition !== undefined;
  const reopening = input.status === "active";
  if (access.projectStatus !== "active" && (settings || input.name !== undefined) && !reopening)
    throw conflict("project_closed", "This project is read-only.");

  const project = await projectRepository.update(access.projectId, input);
  await eventService.record({
    projectId: access.projectId,
    userId: actorId,
    type: "project.updated",
    meta: { changes: input },
  });
  return withImage(project);
}

export const listMembers = (projectId: string) => projectRepository.listMembers(projectId);

// Controllers manage members, but not their own membership (an admin can).
// Anyone may change their own mute switch
export async function putMember(
  access: ProjectAccess,
  actor: SessionUser,
  userId: string,
  input: PutMemberInput
) {
  const existing = await projectRepository.findMember(access.projectId, userId);
  const self = userId === actor.id;
  const onlyOwnNotify = self && input.role === undefined && existing;
  if (!onlyOwnNotify) {
    if (access.role !== "controller") throw forbidden();
    if (self && !access.isAdmin) throw forbidden("You cannot change your own membership.");
  }
  const user = await userRepository.findById(userId);
  if (!user) throw notFound("User not found.");

  const member = await projectRepository.upsertMember({
    projectId: access.projectId,
    userId,
    role: input.role ?? existing?.role ?? "viewer",
    notify: input.notify ?? existing?.notify ?? true,
  });
  if (!existing || (input.role && input.role !== existing.role)) {
    await eventService.record({
      projectId: access.projectId,
      userId: actor.id,
      type: existing ? "member.role_changed" : "member.added",
      meta: { memberId: userId, memberName: user.name, role: member.role, from: existing?.role },
    });
  }
  return member;
}

export async function removeMember(access: ProjectAccess, actor: SessionUser, userId: string) {
  if (userId === actor.id && !access.isAdmin)
    throw forbidden("You cannot remove your own membership.");
  const existing = await projectRepository.findMember(access.projectId, userId);
  if (!existing) throw notFound("Not a member of this project.");
  await projectRepository.deleteMember(access.projectId, userId);
  const user = await userRepository.findById(userId);
  await eventService.record({
    projectId: access.projectId,
    userId: actor.id,
    type: "member.removed",
    meta: { memberId: userId, memberName: user?.name, role: existing.role },
  });
}
