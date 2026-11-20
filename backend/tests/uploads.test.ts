import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { drawings, parties, revisions } from "../src/db/schema";
import { addMember, createProject, createUser, del, post, signIn, type Agent } from "./helpers";

const sha = () => crypto.randomBytes(32).toString("hex");
const pdf = (hash = sha()) => ({
  kind: "pdf",
  originalName: "sheet.pdf",
  sizeBytes: 2048,
  sha256: hash,
});
const inHouse = (title = "Level 3 beams") => ({
  kind: "new",
  origin: "in_house",
  disciplineCode: "st",
  typeCode: "SD",
  level: "l03",
  title,
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("upload start", () => {
  let project: Awaited<ReturnType<typeof createProject>>;
  let agent: Agent;
  let partyId: string;
  const start = (items: object[]) => post(agent, `/api/projects/${project.id}/uploads`, { items });

  beforeAll(async () => {
    project = await createProject();
    const uploader = await createUser();
    await addMember(project.id, uploader.id, "uploader");
    agent = await signIn(uploader.email);
    const [p] = await db
      .insert(parties)
      .values({ name: "ABC Architects", type: "consultant" })
      .returning();
    partyId = p.id;
  });

  it("creates an in-house drawing with a generated number and presigned uploads", async () => {
    const res = await start([
      { clientRef: "a", target: inHouse(), changeNote: "First issue", files: [pdf()] },
    ]).expect(200);
    const [item] = res.body.items;
    expect(item).toMatchObject({ clientRef: "a", ok: true, revCode: "R0" });
    expect(item.drawingNo).toMatch(new RegExp(`^${project.code}-ST-SD-L03-\\d{4}$`));
    expect(item.files[0].uploadUrl).toContain("X-Amz-Signature");
    expect(item.files[0].headers["x-amz-checksum-sha256"]).toBeTruthy();
  });

  it("registers a consultant drawing with its typed number and rejects a second 'new' with that number", async () => {
    const target = {
      kind: "new",
      origin: "consultant",
      partyId,
      drawingNo: " a-101 ",
      disciplineCode: "AR",
      title: "Ground floor plan",
    };
    const ok = await start([
      { clientRef: "c", target, revCode: "b", changeNote: "Tender set", files: [pdf()] },
    ]).expect(200);
    expect(ok.body.items[0]).toMatchObject({ ok: true, drawingNo: "A-101", revCode: "B" });
    const again = await start([
      { clientRef: "c2", target, revCode: "C", changeNote: "Tender set", files: [pdf()] },
    ]);
    expect(again.body.items[0]).toMatchObject({ ok: false, error: { code: "drawing_exists" } });
    // A consultant revision code is required
    const noRev = await start([
      {
        clientRef: "c3",
        target: { ...target, drawingNo: "A-102" },
        changeNote: "Tender",
        files: [pdf()],
      },
    ]);
    expect(noRev.body.items[0].error.code).toBe("rev_required");
  });

  it("items succeed or fail independently", async () => {
    const res = await start([
      { clientRef: "good", target: inHouse(), changeNote: "ok now", files: [pdf()] },
      {
        clientRef: "no-pdf",
        target: inHouse(),
        changeNote: "no pdf",
        files: [{ kind: "dwg", originalName: "a.dwg", sizeBytes: 9, sha256: sha() }],
      },
      {
        clientRef: "bad",
        target: { kind: "existing", drawingId: "not-a-uuid" },
        changeNote: "x",
        files: [],
      },
    ]).expect(200);
    expect(res.body.items.map((i: { ok: boolean }) => i.ok)).toEqual([true, false, false]);
    expect(res.body.items[1].error.code).toBe("invalid_files");
    expect(res.body.items[2].error.code).toBe("validation");
  });

  it("one open revision per drawing, and the same file twice is a duplicate", async () => {
    const hash = sha();
    const first = (
      await start([{ clientRef: "1", target: inHouse(), changeNote: "first", files: [pdf(hash)] }])
    ).body.items[0];
    const blocked = await start([
      {
        clientRef: "2",
        target: { kind: "existing", drawingId: first.drawingId },
        changeNote: "second",
        files: [pdf()],
      },
    ]);
    expect(blocked.body.items[0].error.code).toBe("open_revision");

    // Once R0 is no longer open, the same PDF as R1 is still a duplicate of R0
    await db
      .update(revisions)
      .set({ status: "issued", issuedAt: new Date() })
      .where(eq(revisions.id, first.revisionId));
    const dup = await start([
      {
        clientRef: "3",
        target: { kind: "existing", drawingId: first.drawingId },
        changeNote: "same file",
        files: [pdf(hash)],
      },
    ]);
    expect(dup.body.items[0].error).toMatchObject({
      code: "duplicate_file",
      message: expect.stringContaining("R0"),
    });
    const fresh = await start([
      {
        clientRef: "4",
        target: { kind: "existing", drawingId: first.drawingId },
        changeNote: "new file",
        files: [pdf()],
      },
    ]);
    expect(fresh.body.items[0]).toMatchObject({ ok: true, revCode: "R1" });
  });

  it("discarding the only revision of a never-submitted drawing removes the drawing", async () => {
    const item = (
      await start([{ clientRef: "d", target: inHouse(), changeNote: "oops", files: [pdf()] }])
    ).body.items[0];
    const res = await del(agent, `/api/revisions/${item.revisionId}`).expect(200);
    expect(res.body.drawingDeleted).toBe(true);
    expect(await db.select().from(drawings).where(eq(drawings.id, item.drawingId))).toHaveLength(0);
  });

  it("concurrent in-house uploads get different sequence numbers", async () => {
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        start([
          {
            clientRef: `p${i}`,
            target: inHouse(`Parallel ${i}`),
            changeNote: "parallel",
            files: [pdf()],
          },
        ])
      )
    );
    const numbers = results.map((r) => r.body.items[0].drawingNo);
    expect(new Set(numbers).size).toBe(6);
  });

  it("viewers cannot upload", async () => {
    const viewer = await createUser();
    await addMember(project.id, viewer.id, "viewer");
    await post(await signIn(viewer.email), `/api/projects/${project.id}/uploads`, {
      items: [{ clientRef: "v", target: inHouse(), changeNote: "nope", files: [pdf()] }],
    }).expect(403);
  });
});
