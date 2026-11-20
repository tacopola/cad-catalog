import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { drawings, events, notifications, revisions } from "../src/db/schema";
import { boss, startBoss } from "../src/jobs/boss";
import { transitionRevision } from "../src/modules/revisions/transitions";
import {
  addMember,
  createProject,
  createRevision,
  createUser,
  patch,
  post,
  signIn,
} from "./helpers";

const enabled = Boolean(process.env.TEST_DATABASE_URL);
const statusOf = async (id: string) =>
  (await db.select().from(revisions).where(eq(revisions.id, id)))[0];
const currentOf = async (id: string) =>
  (await db.select().from(drawings).where(eq(drawings.id, id)))[0].currentRevisionId;

async function team(opts: { allowSelfApproval?: boolean } = {}) {
  const project = await createProject(opts);
  const [uploader, approver, approver2, controller, viewer] = await Promise.all([
    createUser({ name: "Una Uploader" }),
    createUser({ name: "Maria Approver" }),
    createUser(),
    createUser(),
    createUser(),
  ]);
  await addMember(project.id, uploader.id, "uploader");
  await addMember(project.id, approver.id, "approver");
  await addMember(project.id, approver2.id, "approver");
  await addMember(project.id, controller.id, "controller");
  await addMember(project.id, viewer.id, "viewer");
  return { project, uploader, approver, approver2, controller, viewer };
}

describe.skipIf(!enabled)("transitionRevision against Postgres", () => {
  it("issuing supersedes the previous revision and moves the current pointer", async () => {
    const t = await team();
    const r0 = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.uploader.id,
      status: "issued",
    });
    const r1 = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.uploader.id,
      status: "in_review",
      drawingId: r0.drawingId,
      revCode: "R1",
    });
    const result = await transitionRevision(db, {
      revisionId: r1.revisionId,
      actorId: t.approver.id,
      action: "issue",
    });
    expect(result).toMatchObject({
      to: "issued",
      supersededRevisionId: r0.revisionId,
      supersededRevCode: "R0",
    });
    expect((await statusOf(r0.revisionId)).status).toBe("superseded");
    // Its stamped copy must be regenerated with the superseded mark before viewers get it
    expect((await statusOf(r0.revisionId)).stampStatus).toBe("pending");
    expect(result.stampRevisionIds.sort()).toEqual([r0.revisionId, r1.revisionId].sort());
    expect(await currentOf(r0.drawingId)).toBe(r1.revisionId);
    const logged = await db.select().from(events).where(eq(events.drawingId, r0.drawingId));
    expect(logged.find((e) => e.type === "revision.issued")?.meta).toMatchObject({
      drawingNo: expect.any(String),
      revCode: "R1",
    });
  });

  it("voiding the current revision clears the pointer without reviving the old one", async () => {
    const t = await team();
    const admin = await createUser({ isAdmin: true });
    const r0 = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.uploader.id,
      status: "issued",
    });
    const r1 = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.uploader.id,
      status: "in_review",
      drawingId: r0.drawingId,
      revCode: "R1",
    });
    await transitionRevision(db, {
      revisionId: r1.revisionId,
      actorId: t.approver.id,
      action: "issue",
    });
    await transitionRevision(db, {
      revisionId: r1.revisionId,
      actorId: admin.id,
      action: "void",
      note: "Wrong sheet",
    });
    expect(await currentOf(r0.drawingId)).toBeNull();
    expect((await statusOf(r0.revisionId)).status).toBe("superseded");
    expect((await statusOf(r1.revisionId)).voidReason).toBe("Wrong sheet");
  });

  it("blocks self-approval, then allows it when the project switch is on", async () => {
    const t = await team();
    await addMember(t.project.id, (await createUser()).id, "viewer");
    const self = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.approver.id,
      status: "in_review",
    });
    await expect(
      transitionRevision(db, {
        revisionId: self.revisionId,
        actorId: t.approver.id,
        action: "issue",
      })
    ).rejects.toMatchObject({
      code: "self_approval",
    });
    const t2 = await team({ allowSelfApproval: true });
    const ok = await createRevision({
      projectId: t2.project.id,
      uploadedBy: t2.approver.id,
      status: "in_review",
    });
    const r = await transitionRevision(db, {
      revisionId: ok.revisionId,
      actorId: t2.approver.id,
      action: "issue",
    });
    expect(r.selfApproved).toBe(true);
    const [issued] = await db
      .select()
      .from(events)
      .where(and(eq(events.revisionId, ok.revisionId), eq(events.type, "revision.issued")));
    expect(issued.meta).toMatchObject({ selfApproved: true });
  });

  it("a controller issues a consultant drawing straight from draft", async () => {
    const t = await team();
    const r = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.controller.id,
      origin: "consultant",
    });
    const result = await transitionRevision(db, {
      revisionId: r.revisionId,
      actorId: t.controller.id,
      action: "issue",
    });
    expect(result.to).toBe("issued");
  });

  it("two concurrent issues of one revision: exactly one wins", async () => {
    const t = await team();
    const r = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.uploader.id,
      status: "in_review",
    });
    const outcomes = await Promise.allSettled([
      transitionRevision(db, { revisionId: r.revisionId, actorId: t.approver.id, action: "issue" }),
      transitionRevision(db, {
        revisionId: r.revisionId,
        actorId: t.approver2.id,
        action: "issue",
      }),
    ]);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find((o) => o.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason.code).toBe("bad_state");
    const issued = await db
      .select()
      .from(events)
      .where(and(eq(events.revisionId, r.revisionId), eq(events.type, "revision.issued")));
    expect(issued).toHaveLength(1);
    // And no "superseded by itself"
    const superseded = await db
      .select()
      .from(events)
      .where(and(eq(events.revisionId, r.revisionId), eq(events.type, "revision.superseded")));
    expect(superseded).toHaveLength(0);
  });

  it("two concurrent issues of different revisions leave exactly one issued", async () => {
    const t = await team();
    const a = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.uploader.id,
      status: "in_review",
    });
    const b = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.uploader.id,
      status: "in_review",
      drawingId: a.drawingId,
      revCode: "R1",
    });
    await Promise.allSettled([
      transitionRevision(db, { revisionId: a.revisionId, actorId: t.approver.id, action: "issue" }),
      transitionRevision(db, {
        revisionId: b.revisionId,
        actorId: t.approver2.id,
        action: "issue",
      }),
    ]);
    const issued = await db
      .select()
      .from(revisions)
      .where(and(eq(revisions.drawingId, a.drawingId), eq(revisions.status, "issued")));
    expect(issued).toHaveLength(1);
    expect(await currentOf(a.drawingId)).toBe(issued[0].id);
  });

  it("return racing issue never leaves the current pointer on a draft", async () => {
    for (let i = 0; i < 5; i++) {
      const t = await team();
      const r = await createRevision({
        projectId: t.project.id,
        uploadedBy: t.uploader.id,
        status: "in_review",
      });
      await Promise.allSettled([
        transitionRevision(db, {
          revisionId: r.revisionId,
          actorId: t.approver.id,
          action: "issue",
        }),
        transitionRevision(db, {
          revisionId: r.revisionId,
          actorId: t.approver2.id,
          action: "return",
          note: "no",
        }),
      ]);
      const { status } = await statusOf(r.revisionId);
      const current = await currentOf(r.drawingId);
      expect(["issued", "draft"]).toContain(status);
      expect(current === r.revisionId).toBe(status === "issued");
    }
  });
});

describe.skipIf(!enabled)("workflow through the API", () => {
  beforeAll(() => startBoss());
  afterAll(() => boss.stop({ graceful: false, wait: false }));

  it("upload, submit, return with a comment, edit, resubmit, issue", async () => {
    const t = await team();
    const uploaderAgent = await signIn(t.uploader.email);
    const approverAgent = await signIn(t.approver.email);
    const old = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.uploader.id,
      status: "issued",
    });
    const draft = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.uploader.id,
      drawingId: old.drawingId,
      revCode: "R1",
    });
    const url = `/api/revisions/${draft.revisionId}/transition`;

    await post(uploaderAgent, url, { action: "submit" }).expect(200);
    // In review: locked
    await patch(uploaderAgent, `/api/revisions/${draft.revisionId}`, {
      changeNote: "edited",
    }).expect(409);
    // Approvers are told
    const review = await db
      .select()
      .from(notifications)
      .where(eq(notifications.kind, "review_requested"));
    expect(review.some((n) => n.userId === t.approver.id)).toBe(true);
    expect(
      (await approverAgent.get("/api/reviews")).body.some(
        (r: { revisionId: string }) => r.revisionId === draft.revisionId
      )
    ).toBe(true);

    await post(approverAgent, url, { action: "return" }).expect(409);
    await post(approverAgent, url, { action: "return", note: "Gridline C is off" }).expect(200);
    await patch(uploaderAgent, `/api/revisions/${draft.revisionId}`, {
      changeNote: "Moved gridline C",
    }).expect(200);
    await post(uploaderAgent, url, { action: "submit" }).expect(200);
    // Uploaders can't issue
    await post(uploaderAgent, url, { action: "issue" }).expect(403);
    const issued = await post(approverAgent, url, { action: "issue" }).expect(200);
    expect(issued.body).toMatchObject({ status: "issued", supersededRevisionId: old.revisionId });

    const register = await uploaderAgent.get(`/api/projects/${t.project.id}/drawings`).expect(200);
    const row = register.body.items.find(
      (d: { drawingId: string }) => d.drawingId === old.drawingId
    );
    expect(row).toMatchObject({ revCode: "R1", status: "issued" });
    const detail = await uploaderAgent.get(`/api/drawings/${old.drawingId}`).expect(200);
    expect(
      detail.body.revisions.map(
        (r: { revCode: string; status: string }) => `${r.revCode}:${r.status}`
      )
    ).toEqual(["R1:issued", "R0:superseded"]);
    const activity = await uploaderAgent.get(`/api/drawings/${old.drawingId}/events`).expect(200);
    expect(activity.body.map((e: { text: string }) => e.text)).toContain(
      "Maria Approver issued R1, superseding R0"
    );
  });

  it("viewers only ever see issued and superseded revisions, counts included", async () => {
    const t = await team();
    await createRevision({ projectId: t.project.id, uploadedBy: t.uploader.id, status: "issued" });
    const draftOnly = await createRevision({ projectId: t.project.id, uploadedBy: t.uploader.id });
    const issued = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.uploader.id,
      status: "issued",
    });
    const openDraft = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.uploader.id,
      drawingId: issued.drawingId,
      revCode: "R1",
    });
    const viewer = await signIn(t.viewer.email);

    const all = await viewer
      .get(`/api/projects/${t.project.id}/drawings?view=all&status=draft`)
      .expect(200);
    expect(all.body.items.every((d: { status: string }) => d.status === "issued")).toBe(true);
    const list = await viewer.get("/api/projects").expect(200);
    expect(list.body.find((p: { id: string }) => p.id === t.project.id).drawingCount).toBe(2);
    await viewer.get(`/api/drawings/${draftOnly.drawingId}`).expect(404);
    const detail = await viewer.get(`/api/drawings/${issued.drawingId}`).expect(200);
    expect(detail.body.revisions.map((r: { id: string }) => r.id)).not.toContain(
      openDraft.revisionId
    );
    await viewer.get(`/api/files/${openDraft.fileId}/download`).expect(404);
    await viewer
      .get(`/api/projects/${t.project.id}/next-rev?drawingId=${issued.drawingId}`)
      .expect(403);

    // Staff see the draft
    const staff = await signIn(t.uploader.email);
    const staffAll = await staff.get(`/api/projects/${t.project.id}/drawings?view=all`).expect(200);
    expect(staffAll.body.total).toBe(3);
  });

  it("batch transitions report each revision on its own", async () => {
    const t = await team();
    const a = await createRevision({ projectId: t.project.id, uploadedBy: t.uploader.id });
    const b = await createRevision({
      projectId: t.project.id,
      uploadedBy: t.uploader.id,
      status: "in_review",
    });
    const otherProject = await createProject();
    const c = await createRevision({ projectId: otherProject.id, uploadedBy: t.uploader.id });
    const agent = await signIn(t.uploader.email);
    const res = await post(agent, "/api/revisions/transition-batch", {
      action: "submit",
      revisionIds: [a.revisionId, b.revisionId, c.revisionId],
    }).expect(200);
    expect(
      res.body.results.map((r: { ok: boolean; error?: { code: string } }) =>
        r.ok ? "ok" : r.error!.code
      )
    ).toEqual(["ok", "bad_state", "not_found"]);
    expect((await statusOf(a.revisionId)).status).toBe("in_review");
  });
});
