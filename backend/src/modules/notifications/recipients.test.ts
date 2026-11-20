import { describe, expect, it } from "vitest";
import { type Member, selectRecipients } from "./recipients";

const m = (userId: string, role: Member["role"], extra: Partial<Member> = {}): Member => ({
  userId,
  role,
  notify: true,
  isActive: true,
  ...extra,
});

const members = [
  m("viewer", "viewer"),
  m("uploader", "uploader"),
  m("approver", "approver"),
  m("controller", "controller"),
  m("muted", "approver", { notify: false }),
  m("inactive", "controller", { isActive: false }),
];
const base = { actorId: "uploader", uploaderId: "uploader", wasIssued: false, members };

describe("selectRecipients", () => {
  it("review requested: approvers and controllers", () =>
    expect(selectRecipients({ ...base, kind: "review_requested" })).toEqual([
      "approver",
      "controller",
    ]));
  it("returned: the uploader", () =>
    expect(selectRecipients({ ...base, kind: "returned", actorId: "approver" })).toEqual([
      "uploader",
    ]));
  it("issued: every member except the actor", () =>
    expect(selectRecipients({ ...base, kind: "issued", actorId: "approver" })).toEqual([
      "viewer",
      "uploader",
      "controller",
    ]));
  it("voided after issue: every member", () =>
    expect(
      selectRecipients({ ...base, kind: "voided", actorId: "admin", wasIssued: true })
    ).toEqual(["viewer", "uploader", "approver", "controller"]));
  it("voided before issue: only the uploader, never viewers", () =>
    expect(selectRecipients({ ...base, kind: "voided", actorId: "admin" })).toEqual(["uploader"]));
  it("stamp failed: controllers", () =>
    expect(selectRecipients({ ...base, kind: "stamp_failed", actorId: null })).toEqual([
      "controller",
    ]));
  it("never the actor", () =>
    expect(selectRecipients({ ...base, kind: "review_requested", actorId: "approver" })).toEqual([
      "controller",
    ]));
  it("never muted or inactive members", () => {
    const all = selectRecipients({ ...base, kind: "issued", actorId: null });
    expect(all).not.toContain("muted");
    expect(all).not.toContain("inactive");
  });
  it("returned to an uploader who became a viewer: nobody", () =>
    expect(
      selectRecipients({
        ...base,
        kind: "returned",
        actorId: "approver",
        members: [m("uploader", "viewer")],
      })
    ).toEqual([]));
});
