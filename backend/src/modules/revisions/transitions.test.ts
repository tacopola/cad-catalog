import { describe, expect, it } from "vitest";
import { checkTransition, type TransitionContext } from "./transitions";

const base: TransitionContext = {
  action: "submit",
  status: "draft",
  origin: "in_house",
  projectActive: true,
  role: "uploader",
  isAdmin: false,
  isUploader: true,
  allowSelfApproval: false,
  note: undefined,
  hasPendingFiles: false,
  hasPdf: true,
  consultantResponse: "none",
};

const check = (over: Partial<TransitionContext>) => checkTransition({ ...base, ...over });
const denied = (over: Partial<TransitionContext>) => {
  try {
    check(over);
  } catch (e) {
    return (e as { code: string }).code;
  }
  return "allowed";
};

describe("any action", () => {
  it("needs an active project", () =>
    expect(denied({ projectActive: false })).toBe("project_closed"));
  it("needs membership", () => expect(denied({ role: null })).toBe("not_a_member"));
  it("admins act as controllers without membership", () =>
    expect(check({ role: null, isAdmin: true })).toBe("in_review"));
});

describe("submit", () => {
  it("moves a draft to review", () => expect(check({})).toBe("in_review"));
  it("only from draft", () => expect(denied({ status: "in_review" })).toBe("bad_state"));
  it("not by viewers", () => expect(denied({ role: "viewer" })).toBe("forbidden"));
  it("not while files upload", () =>
    expect(denied({ hasPendingFiles: true })).toBe("files_pending"));
  it("needs a PDF", () => expect(denied({ hasPdf: false })).toBe("pdf_required"));
});

describe("return", () => {
  const ret = {
    action: "return",
    status: "in_review",
    role: "approver",
    note: "fix grid",
  } as const;
  it("sends back to draft", () => expect(check(ret)).toBe("draft"));
  it("only from review", () => expect(denied({ ...ret, status: "draft" })).toBe("bad_state"));
  it("not by uploaders", () => expect(denied({ ...ret, role: "uploader" })).toBe("forbidden"));
  it("needs a comment", () => expect(denied({ ...ret, note: "  " })).toBe("note_required"));
  it("controllers may return", () => expect(check({ ...ret, role: "controller" })).toBe("draft"));
});

describe("issue", () => {
  const issue = {
    action: "issue",
    status: "in_review",
    role: "approver",
    isUploader: false,
  } as const;
  it("issues a revision in review", () => expect(check(issue)).toBe("issued"));
  it("not by uploaders", () => expect(denied({ ...issue, role: "uploader" })).toBe("forbidden"));
  it("not from draft for in-house", () =>
    expect(denied({ ...issue, status: "draft", role: "controller" })).toBe("bad_state"));
  it("controller issues a consultant draft directly", () =>
    expect(check({ ...issue, status: "draft", role: "controller", origin: "consultant" })).toBe(
      "issued"
    ));
  it("approver cannot issue a consultant draft directly", () =>
    expect(denied({ ...issue, status: "draft", origin: "consultant" })).toBe("bad_state"));
  it("not from issued, superseded or void", () => {
    for (const status of ["issued", "superseded", "void"] as const)
      expect(denied({ ...issue, status })).toBe("bad_state");
  });
  it("needs files ready", () => {
    expect(denied({ ...issue, hasPendingFiles: true })).toBe("files_pending");
    expect(denied({ ...issue, hasPdf: false })).toBe("pdf_required");
  });
  it("blocks self-approval of in-house work", () =>
    expect(denied({ ...issue, isUploader: true })).toBe("self_approval"));
  it("allows self-approval when the project allows it", () =>
    expect(check({ ...issue, isUploader: true, allowSelfApproval: true })).toBe("issued"));
  it("self-approval rule does not apply to consultant drawings", () =>
    expect(check({ ...issue, isUploader: true, origin: "consultant" })).toBe("issued"));
  it("waits for the consultant", () =>
    expect(denied({ ...issue, consultantResponse: "pending" })).toBe("awaiting_consultant"));
  it("blocks a consultant rejection", () =>
    expect(denied({ ...issue, consultantResponse: "C" })).toBe("consultant_rejected"));
  it("accepts consultant A and B", () => {
    expect(check({ ...issue, consultantResponse: "A" })).toBe("issued");
    expect(check({ ...issue, consultantResponse: "B" })).toBe("issued");
  });
});

describe("void", () => {
  const v = { action: "void", status: "issued", role: "controller", note: "wrong file" } as const;
  it("admin only", () => expect(denied(v)).toBe("forbidden"));
  it("admin voids any non-void status", () => {
    for (const status of ["draft", "in_review", "issued", "superseded"] as const)
      expect(check({ ...v, status, isAdmin: true })).toBe("void");
  });
  it("not twice", () => expect(denied({ ...v, status: "void", isAdmin: true })).toBe("bad_state"));
  it("needs a reason", () =>
    expect(denied({ ...v, isAdmin: true, note: "" })).toBe("note_required"));
});
