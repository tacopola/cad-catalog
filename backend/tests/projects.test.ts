import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../src/db";
import { events } from "../src/db/schema";
import {
  addMember,
  createProject,
  createRevision,
  createUser,
  del,
  patch,
  post,
  put,
  signIn,
} from "./helpers";

describe.skipIf(!process.env.TEST_DATABASE_URL)("projects and members", () => {
  it("admin creates a project and adds members with each role", async () => {
    const admin = await createUser({ isAdmin: true });
    const agent = await signIn(admin.email);
    const code = `P${Date.now().toString().slice(-6)}`;
    const created = await post(agent, "/api/projects", {
      code: code.toLowerCase(),
      name: "Tower A",
    }).expect(201);
    expect(created.body.code).toBe(code);
    for (const role of ["viewer", "uploader", "approver", "controller"]) {
      const u = await createUser();
      await put(agent, `/api/projects/${created.body.id}/members/${u.id}`, { role }).expect(200);
    }
    const members = await agent.get(`/api/projects/${created.body.id}/members`).expect(200);
    expect(members.body.map((m: { role: string }) => m.role).sort()).toEqual([
      "approver",
      "controller",
      "uploader",
      "viewer",
    ]);
    const added = await db.select().from(events).where(eq(events.projectId, created.body.id));
    expect(added.filter((e) => e.type === "member.added")).toHaveLength(4);
  });

  it("only admins create projects", async () => {
    const user = await createUser();
    await post(await signIn(user.email), "/api/projects", { code: "XX1", name: "No" }).expect(403);
  });

  it("a controller manages members but not their own membership", async () => {
    const project = await createProject();
    const controller = await createUser();
    const other = await createUser();
    await addMember(project.id, controller.id, "controller");
    const agent = await signIn(controller.email);
    await put(agent, `/api/projects/${project.id}/members/${other.id}`, {
      role: "uploader",
    }).expect(200);
    await put(agent, `/api/projects/${project.id}/members/${other.id}`, {
      role: "approver",
    }).expect(200);
    await put(agent, `/api/projects/${project.id}/members/${controller.id}`, {
      role: "viewer",
    }).expect(403);
    await del(agent, `/api/projects/${project.id}/members/${controller.id}`).expect(403);
    // Their own mute switch is fine
    await put(agent, `/api/projects/${project.id}/members/${controller.id}`, {
      notify: false,
    }).expect(200);
    await del(agent, `/api/projects/${project.id}/members/${other.id}`).expect(204);
  });

  it("lower roles cannot manage members, but can mute themselves", async () => {
    const project = await createProject();
    const approver = await createUser();
    const other = await createUser();
    await addMember(project.id, approver.id, "approver");
    const agent = await signIn(approver.email);
    await put(agent, `/api/projects/${project.id}/members/${other.id}`, { role: "viewer" }).expect(
      403
    );
    await put(agent, `/api/projects/${project.id}/members/${approver.id}`, {
      notify: false,
    }).expect(200);
    await put(agent, `/api/projects/${project.id}/members/${approver.id}`, {
      role: "controller",
    }).expect(403);
  });

  it("non-members get 404; admins open any project", async () => {
    const project = await createProject();
    const outsider = await createUser();
    const admin = await createUser({ isAdmin: true });
    await (await signIn(outsider.email)).get(`/api/projects/${project.id}`).expect(404);
    const res = await (await signIn(admin.email)).get(`/api/projects/${project.id}`).expect(200);
    expect(res.body.role).toBe("controller");
  });

  it("a member of project A gets 404 for project B's drawings, revisions and files", async () => {
    const a = await createProject();
    const b = await createProject();
    const user = await createUser();
    const owner = await createUser();
    await addMember(a.id, user.id, "controller");
    const { drawingId, revisionId, fileId } = await createRevision({
      projectId: b.id,
      uploadedBy: owner.id,
      status: "issued",
    });
    const agent = await signIn(user.email);
    await agent.get(`/api/drawings/${drawingId}`).expect(404);
    await agent.get(`/api/drawings/${drawingId}/events`).expect(404);
    await agent.get(`/api/files/${fileId}/download`).expect(404);
    await post(agent, `/api/revisions/${revisionId}/transition`, { action: "submit" }).expect(404);
    await patch(agent, `/api/drawings/${drawingId}`, { title: "x" }).expect(404);
    await agent.get(`/api/projects/${b.id}/drawings`).expect(404);
  });

  it("an archived project is read-only except an admin changing its status", async () => {
    const project = await createProject();
    const controller = await createUser();
    const admin = await createUser({ isAdmin: true });
    const other = await createUser();
    await addMember(project.id, controller.id, "controller");
    const adminAgent = await signIn(admin.email);
    await patch(adminAgent, `/api/projects/${project.id}`, { status: "archived" }).expect(200);

    const agent = await signIn(controller.email);
    await patch(agent, `/api/projects/${project.id}`, { allowSelfApproval: true }).expect(409);
    await put(agent, `/api/projects/${project.id}/members/${other.id}`, { role: "viewer" }).expect(
      409
    );
    await patch(adminAgent, `/api/projects/${project.id}`, { name: "Renamed" }).expect(409);
    await patch(adminAgent, `/api/projects/${project.id}`, { status: "active" }).expect(200);
    await patch(agent, `/api/projects/${project.id}`, { allowSelfApproval: true }).expect(200);
  });

  it("a controller changes settings but not name or status, and it is logged", async () => {
    const project = await createProject();
    const controller = await createUser();
    await addMember(project.id, controller.id, "controller");
    const agent = await signIn(controller.email);
    await patch(agent, `/api/projects/${project.id}`, { stampPosition: "bottom_left" }).expect(200);
    await patch(agent, `/api/projects/${project.id}`, { status: "archived" }).expect(403);
    const logged = await db.select().from(events).where(eq(events.projectId, project.id));
    expect(logged.some((e) => e.type === "project.updated")).toBe(true);
  });
});
