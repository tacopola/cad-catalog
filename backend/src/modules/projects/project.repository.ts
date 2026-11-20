import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "../../db";
import { drawings, files, projectMembers, projects, revisions, users } from "../../db/schema";
import type { ResourceKind } from "../../middleware/project-access.middleware";

// Project of a project, drawing, revision or file id
async function projectIdOf(from: ResourceKind, id: string): Promise<string | undefined> {
  switch (from) {
    case "project":
      return id;
    case "drawing": {
      const [r] = await db
        .select({ p: drawings.projectId })
        .from(drawings)
        .where(eq(drawings.id, id));
      return r?.p;
    }
    case "revision": {
      const [r] = await db
        .select({ p: drawings.projectId })
        .from(revisions)
        .innerJoin(drawings, eq(drawings.id, revisions.drawingId))
        .where(eq(revisions.id, id));
      return r?.p;
    }
    case "file": {
      const [r] = await db
        .select({ p: drawings.projectId })
        .from(files)
        .innerJoin(revisions, eq(revisions.id, files.revisionId))
        .innerJoin(drawings, eq(drawings.id, revisions.drawingId))
        .where(eq(files.id, id));
      return r?.p;
    }
  }
}

// The record's project, its status, and the user's role there (null if not a member)
export async function accessFor(from: ResourceKind, id: string, userId: string) {
  const projectId = await projectIdOf(from, id);
  if (!projectId) return undefined;
  const [row] = await db
    .select({ projectId: projects.id, status: projects.status, role: projectMembers.role })
    .from(projects)
    .leftJoin(
      projectMembers,
      and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, userId))
    )
    .where(eq(projects.id, projectId));
  return row;
}

// Viewers only count drawings that have a current revision
const drawingCount = (viewerOnly: boolean) =>
  sql<number>`(select count(*) from ${drawings} where ${drawings.projectId} = ${projects.id}${
    viewerOnly ? sql` and ${drawings.currentRevisionId} is not null` : sql``
  })`.mapWith(Number);

const projectColumns = {
  id: projects.id,
  code: projects.code,
  name: projects.name,
  status: projects.status,
  allowSelfApproval: projects.allowSelfApproval,
  stampPosition: projects.stampPosition,
  imageKey: projects.imageKey,
  createdAt: projects.createdAt,
};

export async function listForUser(userId: string, isAdmin: boolean) {
  const rows = await db
    .select({
      ...projectColumns,
      role: projectMembers.role,
      allCount: drawingCount(false),
      currentCount: drawingCount(true),
    })
    .from(projects)
    .leftJoin(
      projectMembers,
      and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, userId))
    )
    .where(isAdmin ? undefined : isNotNull(projectMembers.role))
    .orderBy(asc(projects.code));
  return rows;
}

export async function findById(id: string) {
  const [row] = await db.select(projectColumns).from(projects).where(eq(projects.id, id));
  return row;
}

export async function findByCode(code: string) {
  const [row] = await db.select({ id: projects.id }).from(projects).where(eq(projects.code, code));
  return row;
}

export async function create(values: typeof projects.$inferInsert) {
  const [row] = await db.insert(projects).values(values).returning(projectColumns);
  return row;
}

export async function update(id: string, values: Partial<typeof projects.$inferInsert>) {
  const [row] = await db
    .update(projects)
    .set(values)
    .where(eq(projects.id, id))
    .returning(projectColumns);
  return row;
}

export const listMembers = (projectId: string) =>
  db
    .select({
      userId: users.id,
      name: users.name,
      email: users.email,
      isActive: users.isActive,
      role: projectMembers.role,
      notify: projectMembers.notify,
    })
    .from(projectMembers)
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(eq(projectMembers.projectId, projectId))
    .orderBy(asc(users.name));

export async function findMember(projectId: string, userId: string) {
  const [row] = await db
    .select()
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
  return row;
}

export async function upsertMember(values: typeof projectMembers.$inferInsert) {
  const [row] = await db
    .insert(projectMembers)
    .values(values)
    .onConflictDoUpdate({
      target: [projectMembers.projectId, projectMembers.userId],
      set: { role: values.role, notify: values.notify },
    })
    .returning();
  return row;
}

export async function deleteMember(projectId: string, userId: string) {
  await db
    .delete(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
}
