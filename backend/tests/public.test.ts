import request from "supertest";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../src/db";
import { revisions } from "../src/db/schema";
import { transitionRevision } from "../src/modules/revisions/transitions";
import { addMember, app, createProject, createRevision, createUser, signIn } from "./helpers";

const tokenOf = async (id: string) =>
  (await db.select().from(revisions).where(eq(revisions.id, id)))[0].qrToken;
const check = (token: string) =>
  request(app).get(`/api/public/check/${token}`).set("X-Forwarded-For", "10.9.9.9");

describe.skipIf(!process.env.TEST_DATABASE_URL)("public QR check", () => {
  it("answers current, superseded and withdrawn with only the allowed fields", async () => {
    const project = await createProject();
    const approver = await createUser();
    const uploader = await createUser();
    const admin = await createUser({ isAdmin: true });
    await addMember(project.id, approver.id, "approver");
    await addMember(project.id, uploader.id, "uploader");

    const r0 = await createRevision({
      projectId: project.id,
      uploadedBy: uploader.id,
      status: "issued",
    });
    const current = await check(await tokenOf(r0.revisionId)).expect(200);
    expect(Object.keys(current.body).sort()).toEqual(["drawingNo", "issuedAt", "revCode", "state"]);
    expect(current.body.state).toBe("current");

    const r1 = await createRevision({
      projectId: project.id,
      uploadedBy: uploader.id,
      status: "in_review",
      drawingId: r0.drawingId,
      revCode: "R1",
    });
    // Never issued: same as unknown
    await check(await tokenOf(r1.revisionId)).expect(404);
    await transitionRevision(db, {
      revisionId: r1.revisionId,
      actorId: approver.id,
      action: "issue",
    });
    const old = await check(await tokenOf(r0.revisionId)).expect(200);
    expect(old.body).toMatchObject({ state: "superseded", latestRevCode: "R1" });

    await transitionRevision(db, {
      revisionId: r1.revisionId,
      actorId: admin.id,
      action: "void",
      note: "Withdrawn",
    });
    expect((await check(await tokenOf(r1.revisionId)).expect(200)).body.state).toBe("withdrawn");
    // Superseded, and nothing is current any more
    expect((await check(await tokenOf(r0.revisionId)).expect(200)).body).toMatchObject({
      state: "superseded",
      latestRevCode: null,
    });

    // A signed-in member also gets the drawing link
    const member = await signIn(uploader.email);
    expect(
      (await member.get(`/api/public/check/${await tokenOf(r0.revisionId)}`)).body.drawingId
    ).toBe(r0.drawingId);
  });

  it("404 for unknown tokens", async () => {
    await check("AAAAAAAAAAAAAAAAAAAAAA").expect(404);
    await check("x").expect(404);
  });
});
