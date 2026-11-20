// Upload flow against a real S3-compatible store (MinIO locally). Runs only when
// S3_TEST_ENDPOINT, S3_TEST_BUCKET and the S3_TEST_* keys are set, plus TEST_DATABASE_URL
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, inTransaction } from "../src/db";
import { revisions } from "../src/db/schema";
import { boss, startBoss } from "../src/jobs/boss";
import { validatePdf } from "../src/modules/files/file.service";
import { stampRevision } from "../src/modules/revisions/stamp.service";
import { addMember, createProject, createUser, post, signIn } from "./helpers";

const enabled = Boolean(process.env.TEST_DATABASE_URL && process.env.S3_TEST_ENDPOINT);
const sha256 = (b: Uint8Array) => crypto.createHash("sha256").update(b).digest("hex");

async function samplePdf() {
  const doc = await PDFDocument.create();
  doc.addPage([842, 595]).drawText(`sheet ${crypto.randomUUID()}`, { x: 50, y: 50 });
  return doc.save();
}

describe.skipIf(!enabled)("upload flow against S3", () => {
  beforeAll(() => startBoss());
  afterAll(() => boss.stop({ graceful: false, wait: false }));

  async function setup() {
    const project = await createProject();
    const controller = await createUser();
    const viewer = await createUser();
    await addMember(project.id, controller.id, "controller");
    await addMember(project.id, viewer.id, "viewer");
    return { project, agent: await signIn(controller.email), viewer: await signIn(viewer.email) };
  }

  async function startOne(
    agent: Awaited<ReturnType<typeof signIn>>,
    projectId: string,
    body: Uint8Array,
    declared = body
  ) {
    const res = await post(agent, `/api/projects/${projectId}/uploads`, {
      items: [
        {
          clientRef: "x",
          target: {
            kind: "new",
            origin: "in_house",
            disciplineCode: "ST",
            typeCode: "SD",
            level: "L01",
            title: "S3 test",
          },
          changeNote: "S3 test",
          files: [
            {
              kind: "pdf",
              originalName: "a.pdf",
              sizeBytes: declared.length,
              sha256: sha256(declared),
            },
          ],
        },
      ],
    }).expect(200);
    const item = res.body.items[0];
    const file = item.files[0];
    const put = await fetch(file.uploadUrl, { method: "PUT", headers: file.headers, body });
    return { item, file, put };
  }

  it("start, upload, complete, issue, stamp, download", async () => {
    const { project, agent, viewer } = await setup();
    const bytes = await samplePdf();
    const { item, file, put } = await startOne(agent, project.id, bytes);
    expect(put.status).toBe(200);
    const done = await post(agent, `/api/files/${file.fileId}/complete`).expect(200);
    expect(done.body.status).toBe("uploaded");
    await inTransaction(() => validatePdf(file.fileId));

    await post(agent, `/api/revisions/${item.revisionId}/transition`, { action: "submit" }).expect(
      200
    );
    // The controller uploaded it, so a second person issues it
    const approver = await createUser();
    await addMember(project.id, approver.id, "approver");
    await post(await signIn(approver.email), `/api/revisions/${item.revisionId}/transition`, {
      action: "issue",
    }).expect(200);

    // Before stamping, viewers wait
    const pending = await viewer.get(`/api/files/${file.fileId}/download`);
    expect(pending.status).toBe(409);
    expect(pending.body.error.code).toBe("stamp_pending");

    await inTransaction(() => stampRevision(item.revisionId));
    const [rev] = await db.select().from(revisions).where(eq(revisions.id, item.revisionId));
    expect(rev.stampStatus).toBe("done");
    const link = await viewer.get(`/api/files/${file.fileId}/download`).expect(302);
    const stamped = new Uint8Array(await (await fetch(link.headers.location)).arrayBuffer());
    expect(sha256(stamped)).not.toBe(sha256(bytes));
    // The original is unchanged
    const originalLink = await agent.get(`/api/files/${file.fileId}/download`).expect(302);
    expect(
      sha256(new Uint8Array(await (await fetch(originalLink.headers.location)).arrayBuffer()))
    ).toBe(sha256(bytes));
  });

  it("rejects content that doesn't match the declared checksum", async () => {
    const { project, agent } = await setup();
    const declared = await samplePdf();
    const other = await samplePdf();
    const { file, put } = await startOne(agent, project.id, other, declared);
    // S3 refuses the PUT itself; if a store accepts it, complete must reject it
    if (put.ok) {
      const res = await post(agent, `/api/files/${file.fileId}/complete`).expect(200);
      expect(res.body.status).toBe("rejected");
    } else {
      expect(put.status).toBeGreaterThanOrEqual(400);
    }
  });

  it("rejects a .pdf that is not a PDF", async () => {
    const { project, agent } = await setup();
    const fake = new TextEncoder().encode("<html>not a pdf</html>");
    const { file, put } = await startOne(agent, project.id, fake);
    expect(put.status).toBe(200);
    const res = await post(agent, `/api/files/${file.fileId}/complete`).expect(200);
    expect(res.body).toMatchObject({
      status: "rejected",
      rejectReason: expect.stringContaining("not a valid PDF"),
    });
  });

  it("an admin sets a project picture; anything that isn't an image is refused", async () => {
    const { project, agent } = await setup();
    // 1x1 PNG
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );
    // A controller who isn't an admin can't change it
    await post(agent, `/api/projects/${project.id}/image`, {
      contentType: "image/png",
      sizeBytes: 10,
      sha256: "a".repeat(64),
    }).expect(403);

    const admin = await createUser({ isAdmin: true });
    const adminAgent = await signIn(admin.email);
    const adminUpload = async (bytes: Uint8Array, contentType: string) => {
      const start = await post(adminAgent, `/api/projects/${project.id}/image`, {
        contentType,
        sizeBytes: bytes.length,
        sha256: sha256(bytes),
      }).expect(200);
      await fetch(start.body.uploadUrl, {
        method: "PUT",
        headers: { ...start.body.headers, "Content-Type": contentType },
        body: bytes,
      });
      return post(adminAgent, `/api/projects/${project.id}/image/complete`, {
        key: start.body.key,
      });
    };

    expect((await adminUpload(png, "image/png")).status).toBe(204);
    const detail = await agent.get(`/api/projects/${project.id}`).expect(200);
    expect(detail.body.imageUrl).toMatch(new RegExp(`^/api/projects/${project.id}/image\\?v=`));
    expect(detail.body.imageKey).toBeUndefined();
    const link = await agent.get(`/api/projects/${project.id}/image`).expect(302);
    const res = await fetch(link.headers.location);
    expect(res.headers.get("content-type")).toBe("image/png");

    expect(
      (await adminUpload(new TextEncoder().encode("<svg onload=alert(1)>"), "image/png")).status
    ).toBe(400);
    await post(adminAgent, `/api/projects/${project.id}/image`, {
      contentType: "image/svg+xml",
      sizeBytes: 10,
      sha256: "a".repeat(64),
    }).expect(400);
    await post(adminAgent, `/api/projects/${project.id}/image/complete`, {
      key: "projects/other/image/x.png",
    }).expect(400);
  });
});
