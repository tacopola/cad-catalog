// Shared setup for the integration tests. They need TEST_DATABASE_URL pointing at a
// disposable, migrated and seeded database (npm run test:db makes one)
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import request from "supertest";
import { createApp } from "../src/app";
import { db, inTransaction } from "../src/db";
import {
  drawings,
  files,
  projectMembers,
  projects,
  revisions,
  users,
  type Role,
} from "../src/db/schema";
import { hashPassword } from "../src/lib/passwords";

export const ORIGIN = "http://app.test";
export const PASSWORD = "correct-horse-battery";
export const app = createApp();

export const tag = () => crypto.randomUUID().slice(0, 8);

let hash: string | undefined;
export async function createUser(
  opts: { isAdmin?: boolean; mustChangePassword?: boolean; name?: string } = {}
) {
  hash ??= await hashPassword(PASSWORD);
  const t = tag();
  const [u] = await db
    .insert(users)
    .values({
      email: `user-${t}@test.local`,
      name: opts.name ?? `User ${t}`,
      passwordHash: hash,
      isAdmin: opts.isAdmin ?? false,
      mustChangePassword: opts.mustChangePassword ?? false,
    })
    .returning();
  return u;
}

export async function createProject(opts: { allowSelfApproval?: boolean } = {}) {
  const [p] = await db
    .insert(projects)
    .values({
      code: `T${tag()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")}`.slice(0, 10),
      name: "Test project",
      ...opts,
    })
    .returning();
  return p;
}

export async function addMember(projectId: string, userId: string, role: Role) {
  await db.insert(projectMembers).values({ projectId, userId, role });
}

export type Agent = ReturnType<typeof request.agent>;

// A signed-in browser. Every state-changing call needs the app's Origin
export async function signIn(email: string, password = PASSWORD): Promise<Agent> {
  const agent = request.agent(app);
  // Each test browser gets its own address, so the per-IP login limit doesn't trip
  const ip = `10.${crypto.randomInt(255)}.${crypto.randomInt(255)}.${crypto.randomInt(255)}`;
  await agent
    .post("/api/auth/login")
    .set("Origin", ORIGIN)
    .set("X-Forwarded-For", ip)
    .send({ email, password })
    .expect(200);
  return agent;
}

export const post = (agent: Agent, url: string, body?: object) =>
  agent
    .post(url)
    .set("Origin", ORIGIN)
    .send(body ?? {});
export const patch = (agent: Agent, url: string, body: object) =>
  agent.patch(url).set("Origin", ORIGIN).send(body);
export const put = (agent: Agent, url: string, body: object) =>
  agent.put(url).set("Origin", ORIGIN).send(body);
export const del = (agent: Agent, url: string) => agent.delete(url).set("Origin", ORIGIN);

// A drawing with one revision in the given status and an uploaded PDF, straight in the DB
export async function createRevision(opts: {
  projectId: string;
  uploadedBy: string;
  origin?: "in_house" | "consultant";
  status?: "draft" | "in_review" | "issued";
  drawingId?: string;
  revCode?: string;
}) {
  let drawingId = opts.drawingId;
  if (!drawingId) {
    const [d] = await db
      .insert(drawings)
      .values({
        projectId: opts.projectId,
        drawingNo: `D-${tag().toUpperCase()}`,
        title: "Test drawing",
        origin: opts.origin ?? "in_house",
        disciplineCode: "ST",
        typeCode: opts.origin === "consultant" ? null : "SD",
        level: opts.origin === "consultant" ? null : "L01",
        createdBy: opts.uploadedBy,
      })
      .returning();
    drawingId = d.id;
  }
  const status = opts.status ?? "draft";
  const [r] = await db
    .insert(revisions)
    .values({
      drawingId,
      revCode: opts.revCode ?? "R0",
      status,
      changeNote: "Initial issue",
      uploadedBy: opts.uploadedBy,
      qrToken: crypto.randomBytes(16).toString("base64url"),
      ...(status === "issued" ? { issuedAt: new Date(), stampStatus: "done" as const } : {}),
    })
    .returning();
  if (status === "issued")
    await db.update(drawings).set({ currentRevisionId: r.id }).where(eq(drawings.id, drawingId));
  const fileId = crypto.randomUUID();
  await db.insert(files).values({
    id: fileId,
    revisionId: r.id,
    kind: "pdf",
    status: "uploaded",
    s3Key: `test/${fileId}.pdf`,
    displayName: "x.pdf",
    originalName: "x.pdf",
    sha256: crypto.randomBytes(32).toString("hex"),
    sizeBytes: 10,
  });
  return { drawingId, revisionId: r.id, fileId };
}

// Runs fn like a job or request would: in one transaction
export const tx = inTransaction;
