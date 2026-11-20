import { and, desc, eq, isNotNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "../../db/schema";

const {
  drawings,
  events,
  files,
  projectMembers,
  projects,
  revisions,
  submissionItems,
  submissions,
  users,
} = schema;

type Db = NodePgDatabase<typeof schema>;
type Status = schema.RevisionStatus;
type Role = schema.Role;

export type Action = "submit" | "return" | "issue" | "void";

/** Latest consultant response for this revision. "none" means it was never sent out. */
export type ConsultantResponse = "none" | "pending" | "A" | "B" | "C";

export class TransitionError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "TransitionError";
    this.code = code;
  }
}

export interface TransitionContext {
  action: Action;
  status: Status;
  origin: "consultant" | "in_house";
  projectActive: boolean;
  /** The actor's role on this project, or null if not a member. */
  role: Role | null;
  isAdmin: boolean;
  isUploader: boolean;
  allowSelfApproval: boolean;
  note?: string;
  hasPendingFiles: boolean;
  hasPdf: boolean;
  consultantResponse: ConsultantResponse;
}

const deny = (code: string, message: string): never => {
  throw new TransitionError(code, message);
};

/**
 * Pure rule check. Returns the target status or throws a TransitionError.
 * No database access, so every rule can be unit tested directly.
 */
export function checkTransition(c: TransitionContext): Status {
  if (!c.projectActive) deny("project_closed", "This project is read-only.");

  const note = c.note?.trim() ?? "";
  // Admins can do anything a controller can, on any project.
  const role: Role | null = c.isAdmin ? "controller" : c.role;
  if (!role) deny("not_a_member", "You are not a member of this project.");

  const filesReady = () => {
    if (c.hasPendingFiles) deny("files_pending", "Some files are still uploading.");
    if (!c.hasPdf) deny("pdf_required", "A PDF is required so the drawing can be viewed on site.");
  };

  switch (c.action) {
    case "submit": {
      if (c.status !== "draft") deny("bad_state", "Only a draft can be sent for review.");
      if (role === "viewer") deny("forbidden", "Viewers cannot send drawings for review.");
      filesReady();
      return "in_review";
    }

    case "return": {
      if (c.status !== "in_review") deny("bad_state", "Only a revision in review can be returned.");
      if (role !== "approver" && role !== "controller")
        deny("forbidden", "Only an approver or document controller can return a revision.");
      if (!note) deny("note_required", "A comment is required when returning a revision.");
      return "draft";
    }

    case "issue": {
      if (role !== "approver" && role !== "controller")
        deny("forbidden", "Only an approver or document controller can issue a revision.");

      // Consultant drawings skip internal review: the controller registers and issues them.
      const directIssue =
        c.origin === "consultant" && c.status === "draft" && role === "controller";
      if (c.status !== "in_review" && !directIssue)
        deny("bad_state", "Only a revision in review can be issued.");

      filesReady();

      if (c.origin === "in_house" && c.isUploader && !c.allowSelfApproval)
        deny("self_approval", "You cannot approve your own revision on this project.");

      if (c.consultantResponse === "pending")
        deny("awaiting_consultant", "This revision is still awaiting the consultant's response.");
      if (c.consultantResponse === "C")
        deny(
          "consultant_rejected",
          "The consultant rejected this revision. Upload a new revision."
        );

      return "issued";
    }

    case "void": {
      if (!c.isAdmin) deny("forbidden", "Only an admin can void a revision.");
      if (c.status === "void") deny("bad_state", "This revision is already void.");
      if (!note) deny("note_required", "A reason is required to void a revision.");
      return "void";
    }
  }
}

export interface TransitionInput {
  revisionId: string;
  actorId: string;
  action: Action;
  note?: string;
}

export interface TransitionResult {
  revisionId: string;
  drawingId: string;
  projectId: string;
  drawingNo: string;
  revCode: string;
  from: Status;
  to: Status;
  /** The event row written for this action. */
  eventId: string;
  /** Set when issuing replaced a previously issued revision. */
  supersededRevisionId: string | null;
  supersededRevCode: string | null;
  selfApproved: boolean;
  /** Revisions whose stamped PDF must be (re)generated after commit. */
  stampRevisionIds: string[];
}

const eventType: Record<Action, string> = {
  submit: "revision.submitted",
  return: "revision.returned",
  issue: "revision.issued",
  void: "revision.voided",
};

/**
 * The only place revision status may change. Status change, current-revision pointer
 * and event rows are written in one transaction.
 *
 * Side effects (emails, PDF stamping) are NOT done here. Run them after the transaction
 * commits, driven by the returned result.
 */
export async function transitionRevision(
  db: Db,
  input: TransitionInput
): Promise<TransitionResult> {
  return db.transaction(async (tx) => {
    // Lock the drawing (serializes every transition on it) AND the revision. Locking only
    // the drawing is not enough: a transaction that waited for the lock would still see
    // the revision row as it was before the wait (READ COMMITTED), so a racing "return"
    // could move an issued revision back to draft. Postgres re-reads locked rows after
    // the wait, so both rows are current here.
    const [row] = await tx
      .select({ revision: revisions, drawing: drawings, project: projects })
      .from(revisions)
      .innerJoin(drawings, eq(drawings.id, revisions.drawingId))
      .innerJoin(projects, eq(projects.id, drawings.projectId))
      .where(eq(revisions.id, input.revisionId))
      .for("update", { of: [drawings, revisions] });
    if (!row) throw new TransitionError("not_found", "Revision not found.");
    const { revision, drawing, project } = row;

    const [actor] = await tx.select().from(users).where(eq(users.id, input.actorId));
    if (!actor || !actor.isActive) throw new TransitionError("not_found", "User not found.");

    const [membership] = await tx
      .select({ role: projectMembers.role })
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, project.id), eq(projectMembers.userId, actor.id)));

    const revisionFiles = await tx
      .select({ kind: files.kind, status: files.status })
      .from(files)
      .where(eq(files.revisionId, revision.id));

    const [latestSubmission] = await tx
      .select({ responseCode: submissionItems.responseCode })
      .from(submissionItems)
      .innerJoin(submissions, eq(submissions.id, submissionItems.submissionId))
      .where(eq(submissionItems.revisionId, revision.id))
      .orderBy(desc(submissions.submittedAt))
      .limit(1);

    const isUploader = revision.uploadedBy === actor.id;
    const from = revision.status;
    const to = checkTransition({
      action: input.action,
      status: from,
      origin: drawing.origin,
      projectActive: project.status === "active",
      role: membership?.role ?? null,
      isAdmin: actor.isAdmin,
      isUploader,
      allowSelfApproval: project.allowSelfApproval,
      note: input.note,
      hasPendingFiles: revisionFiles.some((f) => f.status === "pending"),
      hasPdf: revisionFiles.some((f) => f.kind === "pdf" && f.status === "uploaded"),
      consultantResponse: !latestSubmission ? "none" : (latestSubmission.responseCode ?? "pending"),
    });

    const note = input.note?.trim() || null;
    const selfApproved = to === "issued" && drawing.origin === "in_house" && isUploader;
    const names = { drawingNo: drawing.drawingNo, revCode: revision.revCode };
    let supersededRevisionId: string | null = null;
    let supersededRevCode: string | null = null;
    const stampRevisionIds: string[] = [];

    if (to === "issued") {
      // Supersede first: the partial unique index allows only one issued revision per drawing.
      // A stamped copy goes back to pending until it carries the superseded mark, so viewers
      // never download a stale "issued" copy
      const [old] = await tx
        .update(revisions)
        .set({ status: "superseded" })
        .where(and(eq(revisions.drawingId, drawing.id), eq(revisions.status, "issued")))
        .returning({
          id: revisions.id,
          revCode: revisions.revCode,
          stampStatus: revisions.stampStatus,
        });
      if (old) {
        supersededRevisionId = old.id;
        supersededRevCode = old.revCode;
        if (old.stampStatus) {
          await tx
            .update(revisions)
            .set({ stampStatus: "pending" })
            .where(eq(revisions.id, old.id));
          stampRevisionIds.push(old.id);
        }
        await tx.insert(events).values({
          projectId: project.id,
          drawingId: drawing.id,
          revisionId: old.id,
          userId: null,
          type: "revision.superseded",
          meta: {
            drawingNo: drawing.drawingNo,
            revCode: old.revCode,
            supersededBy: revision.id,
            supersededByRevCode: revision.revCode,
          },
        });
      }
      await tx
        .update(revisions)
        .set({
          status: "issued",
          reviewedBy: actor.id,
          issuedAt: new Date(),
          stampStatus: "pending",
        })
        .where(eq(revisions.id, revision.id));
      stampRevisionIds.push(revision.id);
      await tx
        .update(drawings)
        .set({ currentRevisionId: revision.id })
        .where(eq(drawings.id, drawing.id));
    } else if (to === "void") {
      await tx
        .update(revisions)
        .set({ status: "void", voidReason: note })
        .where(eq(revisions.id, revision.id));
      // A stamped copy is regenerated with the withdrawn mark
      if (revision.stampStatus) {
        await tx
          .update(revisions)
          .set({ stampStatus: "pending" })
          .where(and(eq(revisions.id, revision.id), isNotNull(revisions.stampStatus)));
        stampRevisionIds.push(revision.id);
      }
      // Voiding the current revision leaves the drawing with no current revision.
      // The previous one is NOT revived automatically; someone must issue a new revision.
      if (drawing.currentRevisionId === revision.id) {
        await tx
          .update(drawings)
          .set({ currentRevisionId: null })
          .where(eq(drawings.id, drawing.id));
      }
    } else {
      await tx
        .update(revisions)
        .set({ status: to, reviewedBy: input.action === "return" ? actor.id : null })
        .where(eq(revisions.id, revision.id));
    }

    const [event] = await tx
      .insert(events)
      .values({
        projectId: project.id,
        drawingId: drawing.id,
        revisionId: revision.id,
        userId: actor.id,
        type: eventType[input.action],
        meta: {
          ...names,
          from,
          to,
          note,
          ...(selfApproved ? { selfApproved: true } : {}),
          ...(supersededRevCode ? { supersededRevCode } : {}),
        },
      })
      .returning({ id: events.id });

    return {
      revisionId: revision.id,
      drawingId: drawing.id,
      projectId: project.id,
      ...names,
      from,
      to,
      eventId: event.id,
      supersededRevisionId,
      supersededRevCode,
      selfApproved,
      stampRevisionIds,
    };
  });
}
