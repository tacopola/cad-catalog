import { alias } from "drizzle-orm/pg-core";
import {
  type AnyColumn,
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  or,
  sql,
} from "drizzle-orm";
import { db } from "../../db";
import {
  disciplines,
  drawings,
  drawingTypes,
  files,
  parties,
  projects,
  revisions,
  users,
} from "../../db/schema";
import type { RegisterQuery } from "./drawing.schema";

const current = alias(revisions, "current_rev");

// LIKE pattern for a search term (its own % and _ match literally)
const contains = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const SORTS: Record<string, AnyColumn> = {
  drawingNo: drawings.drawingNo,
  title: drawings.title,
  discipline: drawings.disciplineCode,
  issuedAt: revisions.issuedAt,
};

// The register. view=current: drawings with a current revision, at that revision.
// view=all: every drawing at its newest revision (and its current code if different)
export async function register(projectId: string, query: RegisterQuery) {
  const shown =
    query.view === "current"
      ? drawings.currentRevisionId
      : sql`(select r.id from ${revisions} r where r.drawing_id = ${drawings.id} order by r.created_at desc limit 1)`;

  const where = and(
    eq(drawings.projectId, projectId),
    query.view === "current" ? isNotNull(drawings.currentRevisionId) : undefined,
    query.q
      ? or(ilike(drawings.drawingNo, contains(query.q)), ilike(drawings.title, contains(query.q)))
      : undefined,
    query.discipline ? eq(drawings.disciplineCode, query.discipline) : undefined,
    query.origin ? eq(drawings.origin, query.origin) : undefined,
    query.status ? eq(revisions.status, query.status) : undefined
  );

  const desc_ = query.sort.startsWith("-");
  const sortColumn = SORTS[query.sort.replace(/^-/, "")];
  const base = db
    .select({
      drawingId: drawings.id,
      drawingNo: drawings.drawingNo,
      title: drawings.title,
      disciplineCode: drawings.disciplineCode,
      origin: drawings.origin,
      revisionId: revisions.id,
      revCode: revisions.revCode,
      status: revisions.status,
      issuedAt: revisions.issuedAt,
      stampStatus: revisions.stampStatus,
      currentRevCode: current.revCode,
      total: sql<number>`count(*) over ()`.mapWith(Number),
    })
    .from(drawings)
    .innerJoin(revisions, sql`${revisions.id} = ${shown}`)
    .leftJoin(current, eq(current.id, drawings.currentRevisionId))
    .where(where)
    .orderBy(desc_ ? sql`${sortColumn} desc nulls last` : asc(sortColumn), asc(drawings.drawingNo))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);

  const rows = await base;
  return { items: rows.map(({ total: _t, ...r }) => r), total: rows[0]?.total ?? 0 };
}

export async function findById(id: string) {
  const [row] = await db
    .select({
      drawing: drawings,
      partyName: parties.name,
      disciplineName: disciplines.name,
      typeName: drawingTypes.name,
      project: {
        id: projects.id,
        code: projects.code,
        name: projects.name,
        status: projects.status,
        allowSelfApproval: projects.allowSelfApproval,
      },
    })
    .from(drawings)
    .innerJoin(projects, eq(projects.id, drawings.projectId))
    .innerJoin(disciplines, eq(disciplines.code, drawings.disciplineCode))
    .leftJoin(drawingTypes, eq(drawingTypes.code, drawings.typeCode))
    .leftJoin(parties, eq(parties.id, drawings.partyId))
    .where(eq(drawings.id, id));
  return row;
}

const uploader = alias(users, "uploader");
const reviewer = alias(users, "reviewer");

export function revisionsOf(drawingId: string, statuses?: string[]) {
  return db
    .select({
      id: revisions.id,
      revCode: revisions.revCode,
      status: revisions.status,
      changeNote: revisions.changeNote,
      uploadedBy: revisions.uploadedBy,
      uploaderName: uploader.name,
      reviewerName: reviewer.name,
      issuedAt: revisions.issuedAt,
      voidReason: revisions.voidReason,
      stampStatus: revisions.stampStatus,
      createdAt: revisions.createdAt,
    })
    .from(revisions)
    .innerJoin(uploader, eq(uploader.id, revisions.uploadedBy))
    .leftJoin(reviewer, eq(reviewer.id, revisions.reviewedBy))
    .where(
      and(
        eq(revisions.drawingId, drawingId),
        statuses
          ? inArray(revisions.status, statuses as (typeof revisions.status.enumValues)[number][])
          : undefined
      )
    )
    .orderBy(desc(revisions.createdAt));
}

export function filesOf(revisionIds: string[]) {
  if (!revisionIds.length) return Promise.resolve([]);
  return db
    .select({
      id: files.id,
      revisionId: files.revisionId,
      kind: files.kind,
      status: files.status,
      rejectReason: files.rejectReason,
      displayName: files.displayName,
      originalName: files.originalName,
      sizeBytes: files.sizeBytes,
    })
    .from(files)
    .where(inArray(files.revisionId, revisionIds))
    .orderBy(asc(files.kind));
}

export async function update(id: string, values: Partial<typeof drawings.$inferInsert>) {
  const [row] = await db.update(drawings).set(values).where(eq(drawings.id, id)).returning();
  return row;
}

export async function revCodes(drawingId: string) {
  const rows = await db
    .select({ revCode: revisions.revCode })
    .from(revisions)
    .where(eq(revisions.drawingId, drawingId));
  return rows.map((r) => r.revCode);
}
