import { env } from "../../config/env";
import type { NotificationKind } from "./recipients";

export interface EmailItem {
  drawingId: string | null;
  drawingNo: string;
  title: string | null;
  revCode: string;
  changeNote: string | null;
  note: string | null;
  supersededRevCode: string | null;
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!
  );
const link = (path: string) => `${env.APP_URL}${path}`;
const drawingLink = (i: EmailItem) =>
  i.drawingId ? link(`/drawings/${i.drawingId}`) : link("/projects");

export function buildEmail(kind: NotificationKind, projectCode: string, items: EmailItem[]) {
  const first = items[0];
  const many = items.length > 1;
  const subjects: Record<NotificationKind, string> = {
    issued: `[${projectCode}] ${items.length} drawing${many ? "s" : ""} issued for construction`,
    review_requested: many
      ? `[${projectCode}] Review requested: ${items.length} drawings`
      : `[${projectCode}] Review requested: ${first.drawingNo} ${first.revCode}`,
    returned: many
      ? `[${projectCode}] Returned: ${items.length} drawings`
      : `[${projectCode}] Returned: ${first.drawingNo} ${first.revCode}`,
    voided: many
      ? `[${projectCode}] Withdrawn: ${items.length} drawings`
      : `[${projectCode}] Withdrawn: ${first.drawingNo} ${first.revCode}`,
    stamp_failed: `[${projectCode}] Stamping failed: ${first.drawingNo} ${first.revCode}`,
  };
  const intro: Record<NotificationKind, string> = {
    issued: "These drawings were issued for construction. Use only these revisions on site.",
    review_requested: "These revisions are waiting for your review.",
    returned:
      "Your revision was returned with a comment. Edit the draft and send it for review again.",
    voided: "These revisions were withdrawn. Stop using them and remove printed copies from site.",
    stamp_failed:
      "The stamped PDF could not be generated. Viewers cannot download it until stamping is retried.",
  };

  const lines = items.map((i) => {
    const parts = [`${i.drawingNo} ${i.revCode}${i.title ? ` - ${i.title}` : ""}`];
    if (kind === "issued" && i.supersededRevCode) parts.push(`Replaces ${i.supersededRevCode}`);
    if (kind === "issued" && i.changeNote) parts.push(`Change: ${i.changeNote}`);
    if (i.note && (kind === "returned" || kind === "voided"))
      parts.push(`${kind === "returned" ? "Comment" : "Reason"}: ${i.note}`);
    return { parts, url: drawingLink(i) };
  });

  const text = [
    intro[kind],
    "",
    ...lines.flatMap((l) => [...l.parts, l.url, ""]),
    kind === "review_requested" ? `All reviews: ${link("/reviews")}` : "",
  ]
    .join("\n")
    .trim();
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#222;line-height:1.5">
<p>${esc(intro[kind])}</p>
<ul style="padding-left:18px">${lines
    .map(
      (l) =>
        `<li style="margin-bottom:10px"><a href="${esc(l.url)}"><strong>${esc(l.parts[0])}</strong></a>${l.parts
          .slice(1)
          .map((p) => `<br>${esc(p)}`)
          .join("")}</li>`
    )
    .join("")}</ul>
${kind === "review_requested" ? `<p><a href="${esc(link("/reviews"))}">Open my reviews</a></p>` : ""}
</body></html>`;
  return { subject: subjects[kind], text, html };
}
