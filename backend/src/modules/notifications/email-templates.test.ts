import { describe, expect, it } from "vitest";
import { buildEmail, type EmailItem } from "./email-templates";

const item = (over: Partial<EmailItem> = {}): EmailItem => ({
  drawingId: "d1",
  drawingNo: "A-101",
  title: "Ground floor plan",
  revCode: "B",
  changeNote: "Moved gridline C",
  note: null,
  supersededRevCode: "A",
  uploaderName: "Ken Lim",
  actorName: "Maria Tan",
  ...over,
});
const ctx = {
  project: { id: "p1", code: "P2401", name: "Marina Tower Residences" },
  recipientName: "Sarah",
};

describe("buildEmail", () => {
  it("review request: 'For review' subject, uploader, and a link to the drawing", () => {
    const e = buildEmail("review_requested", ctx, [item()]);
    expect(e.subject).toBe("[P2401] For review: A-101 Rev B");
    expect(e.text).toContain("Ken Lim sent this revision for review");
    expect(e.text).toContain("http://app.test/drawings/d1");
    expect(e.html).toContain("Review the drawing");
  });
  it("several reviews point to My reviews", () => {
    const e = buildEmail("review_requested", ctx, [item(), item({ drawingNo: "A-102" })]);
    expect(e.subject).toBe("[P2401] For review: 2 drawings");
    expect(e.text).toContain("http://app.test/reviews");
  });
  it("issue lists what each revision replaces", () => {
    const e = buildEmail("issued", ctx, [item(), item({ drawingNo: "A-102" })]);
    expect(e.subject).toBe("[P2401] 2 drawings issued for construction");
    expect(e.text).toContain("Replaces: A");
    expect(e.text).toContain("http://app.test/projects/p1");
  });
  it("return shows the comment", () => {
    expect(buildEmail("returned", ctx, [item({ note: "Gridline C is off" })]).text).toContain(
      "Comment: Gridline C is off"
    );
  });
  it("escapes what users typed", () => {
    const e = buildEmail("returned", ctx, [item({ note: '<script>alert("x")</script>' })]);
    expect(e.html).not.toContain("<script>");
    expect(e.html).toContain("&lt;script&gt;");
  });
  it("never has attachments or images other than the logo", () => {
    const e = buildEmail("issued", ctx, [item()]);
    expect(e.html.match(/<img /g)).toHaveLength(1);
  });
});
