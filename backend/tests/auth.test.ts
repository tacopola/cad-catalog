import { eq } from "drizzle-orm";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { db } from "../src/db";
import { sessions } from "../src/db/schema";
import { sentMail } from "../src/lib/mailer";
import { app, createUser, ORIGIN, PASSWORD, patch, post, signIn } from "./helpers";

// The token in the newest emailed link to this address
function tokenFrom(email: string, path: string) {
  const mail = [...sentMail].reverse().find((m) => m.to === email);
  const token = mail && new RegExp(`/${path}\\?token=([\\w-]+)`).exec(mail.text)?.[1];
  if (!token) throw new Error(`No ${path} link emailed to ${email}`);
  return token;
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("auth", () => {
  it("signs in with the right password and not with a wrong one", async () => {
    const user = await createUser();
    const agent = await signIn(user.email);
    const me = await agent.get("/api/auth/me").expect(200);
    expect(me.body).toMatchObject({ email: user.email, isAdmin: false });

    const bad = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: user.email, password: "wrong-password-123" });
    expect(bad.status).toBe(401);
    expect(bad.body.error).toMatchObject({
      code: "unauthorized",
      message: "Invalid email or password.",
    });
    // Same answer for an unknown email
    const unknown = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: "nobody@test.local", password: PASSWORD });
    expect(unknown.body.error.message).toBe("Invalid email or password.");
  });

  it("forces a temporary password to be changed before anything else", async () => {
    const user = await createUser({ mustChangePassword: true });
    const agent = await signIn(user.email);
    const blocked = await agent.get("/api/projects");
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("password_change_required");

    await post(agent, "/api/auth/change-password", {
      currentPassword: PASSWORD,
      newPassword: "short",
    }).expect(400);
    const changed = await post(agent, "/api/auth/change-password", {
      currentPassword: PASSWORD,
      newPassword: "a-brand-new-password",
    }).expect(200);
    expect(changed.body.mustChangePassword).toBe(false);
    await agent.get("/api/projects").expect(200);
  });

  it("a deactivated user is signed out everywhere and cannot sign in", async () => {
    const admin = await createUser({ isAdmin: true });
    const user = await createUser();
    const adminAgent = await signIn(admin.email);
    const userAgent = await signIn(user.email);
    await userAgent.get("/api/auth/me").expect(200);

    await patch(adminAgent, `/api/users/${user.id}`, { isActive: false }).expect(200);
    await userAgent.get("/api/auth/me").expect(401);
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(0);
    await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email: user.email, password: PASSWORD })
      .expect(401);
  });

  it("an admin cannot deactivate themselves", async () => {
    const admin = await createUser({ isAdmin: true });
    const agent = await signIn(admin.email);
    await patch(agent, `/api/users/${admin.id}`, { isActive: false }).expect(400);
  });

  it("an admin invites a user, who chooses their own password from the email", async () => {
    const admin = await createUser({ isAdmin: true });
    const agent = await signIn(admin.email);
    const email = `new-${Date.now()}@test.local`;
    const created = await post(agent, "/api/users", { email, name: "New Person" }).expect(201);
    expect(created.body).toMatchObject({ invited: true, inviteSent: true });
    const token = tokenFrom(email, "accept-invite");

    // No password yet: can't sign in
    await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .send({ email, password: PASSWORD })
      .expect(401);
    await request(app)
      .post("/api/auth/invite/accept")
      .set("Origin", ORIGIN)
      .send({ token, password: "short" })
      .expect(400);
    await request(app)
      .post("/api/auth/invite/accept")
      .set("Origin", ORIGIN)
      .send({ token, password: "my-own-password-1" })
      .expect(204);
    // The link works once
    await request(app)
      .post("/api/auth/invite/accept")
      .set("Origin", ORIGIN)
      .send({ token, password: "my-own-password-2" })
      .expect(400);
    const fresh = await signIn(email, "my-own-password-1");
    expect((await fresh.get("/api/auth/me")).body.mustChangePassword).toBe(false);
    // Already set up: no more invites
    await post(agent, `/api/users/${created.body.id}/resend-invite`).expect(400);
  });

  it("an admin sends a reset link; using it signs the user out everywhere", async () => {
    const admin = await createUser({ isAdmin: true });
    const user = await createUser();
    const adminAgent = await signIn(admin.email);
    const userAgent = await signIn(user.email);
    await post(adminAgent, `/api/users/${user.id}/send-password-reset`).expect(200);
    const token = tokenFrom(user.email, "reset-password");
    await request(app)
      .post("/api/auth/password/reset")
      .set("Origin", ORIGIN)
      .send({ token, password: "brand-new-password-9" })
      .expect(204);
    await userAgent.get("/api/auth/me").expect(401);
    await signIn(user.email, "brand-new-password-9");
    // Only admins send them
    await post(userAgent, `/api/users/${admin.id}/send-password-reset`).expect(401);
  });

  it("rejects a state-changing request from another origin", async () => {
    const user = await createUser();
    const agent = await signIn(user.email);
    const res = await agent.post("/api/auth/logout").set("Origin", "https://evil.example");
    expect(res.status).toBe(403);
    // And without any Origin
    expect((await agent.post("/api/auth/logout")).status).toBe(403);
  });

  it("rejects a non-JSON body", async () => {
    const user = await createUser();
    const res = await request(app)
      .post("/api/auth/login")
      .set("Origin", ORIGIN)
      .type("form")
      .send(`email=${user.email}&password=${PASSWORD}`);
    expect(res.status).toBe(415);
  });

  it("rate limits the sixth login attempt in a minute", async () => {
    const user = await createUser();
    const statuses = [];
    for (let i = 0; i < 6; i++) {
      const res = await request(app)
        .post("/api/auth/login")
        .set("Origin", ORIGIN)
        .send({ email: user.email, password: "wrong-password-xx" });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
  });
});
