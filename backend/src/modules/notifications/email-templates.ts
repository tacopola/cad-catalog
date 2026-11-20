import {
  appLink,
  button,
  detailsTable,
  emailLayout,
  escapeHtml,
  linkFallback,
  paragraph,
  statusLabel,
  type Tone,
} from "./email-layout";
import type { NotificationKind } from "./recipients";

export interface EmailItem {
  drawingId: string | null;
  drawingNo: string;
  title: string | null;
  revCode: string;
  changeNote: string | null;
  // Return comment or withdrawal reason
  note: string | null;
  supersededRevCode: string | null;
  uploaderName: string | null;
  // Who submitted, returned, issued or withdrew it
  actorName: string | null;
}

export interface EmailContext {
  project: { id: string; code: string; name: string };
  recipientName: string;
}

const rev = (i: EmailItem) => `${i.drawingNo} Rev ${i.revCode}`;
const drawingLink = (i: EmailItem) =>
  i.drawingId ? appLink(`/drawings/${i.drawingId}`) : appLink("/projects");

interface Copy {
  subject: string;
  label: [string, Tone];
  heading: string;
  intro: string;
  rows: (i: EmailItem) => [string, string | null | undefined][];
  action: { label: string; href: string };
}

function copyFor(kind: NotificationKind, ctx: EmailContext, items: EmailItem[]): Copy {
  const first = items[0];
  const many = items.length > 1;
  const code = ctx.project.code;
  const count = `${items.length} drawings`;
  const base = (i: EmailItem): [string, string | null][] => [
    ["Drawing", i.drawingNo],
    ["Title", i.title],
    ["Revision", i.revCode],
  ];
  const single = { label: "Open the drawing", href: drawingLink(first) };

  switch (kind) {
    case "review_requested":
      return {
        subject: `[${code}] For review: ${many ? count : rev(first)}`,
        label: ["For review", "info"],
        heading: many
          ? `${count} are waiting for your review`
          : `${rev(first)} is waiting for your review`,
        intro: `${first.uploaderName ?? "Someone"} sent ${many ? "these revisions" : "this revision"} for review on ${code} ${ctx.project.name}. Check ${many ? "each one" : "it"}, then issue it for construction or return it with a comment.`,
        rows: (i) => [...base(i), ["Uploaded by", i.uploaderName], ["What changed", i.changeNote]],
        action: many
          ? { label: "Open my reviews", href: appLink("/reviews") }
          : { label: "Review the drawing", href: drawingLink(first) },
      };
    case "returned":
      return {
        subject: `[${code}] Returned: ${many ? count : rev(first)}`,
        label: ["Returned for changes", "warning"],
        heading: many ? `${count} were returned to you` : `${rev(first)} was returned to you`,
        intro: `${first.actorName ?? "A reviewer"} returned ${many ? "these revisions" : "your revision"} with a comment. Update the draft and send it for review again.`,
        rows: (i) => [...base(i), ["Comment", i.note], ["Returned by", i.actorName]],
        action: { label: many ? "Open the drawing" : "Open the draft", href: drawingLink(first) },
      };
    case "issued":
      return {
        subject: `[${code}] ${items.length} drawing${many ? "s" : ""} issued for construction`,
        label: ["Issued for construction", "success"],
        heading: many
          ? `${count} issued for construction`
          : `${rev(first)} is issued for construction`,
        intro: `Use only ${many ? "these revisions" : "this revision"} on site. Prints of the revision${many ? "s" : ""} ${many ? "they replace" : "it replaces"} are now out of date.`,
        rows: (i) => [
          ...base(i),
          ["Replaces", i.supersededRevCode],
          ["What changed", i.changeNote],
          ["Issued by", i.actorName],
        ],
        action: many
          ? { label: "Open the drawing register", href: appLink(`/projects/${ctx.project.id}`) }
          : single,
      };
    case "voided":
      return {
        subject: `[${code}] Withdrawn: ${many ? count : rev(first)}`,
        label: ["Withdrawn", "danger"],
        heading: many ? `${count} were withdrawn` : `${rev(first)} was withdrawn`,
        intro: `Stop using ${many ? "these revisions" : "this revision"} and remove printed copies from site.`,
        rows: (i) => [...base(i), ["Reason", i.note], ["Withdrawn by", i.actorName]],
        action: single,
      };
    case "stamp_failed":
      return {
        subject: `[${code}] Action needed: stamping failed for ${rev(first)}`,
        label: ["Action needed", "danger"],
        heading: `The stamped PDF of ${rev(first)} could not be made`,
        intro:
          "Viewers can't download the PDF until stamping works. Open the drawing and choose Retry stamping.",
        rows: base,
        action: single,
      };
  }
}

// One email for a group of notifications (same person, project and kind)
export function buildEmail(kind: NotificationKind, ctx: EmailContext, items: EmailItem[]) {
  const c = copyFor(kind, ctx, items);
  const footerNote = `You get this because you're a member of ${ctx.project.code} ${ctx.project.name}. You can turn these emails off in the project's settings.`;

  const html = emailLayout({
    preheader: c.intro,
    heading: c.heading,
    body: [
      statusLabel(c.label[0], c.label[1]),
      paragraph(`Hi ${escapeHtml(ctx.recipientName)},`),
      paragraph(escapeHtml(c.intro)),
      ...items.map((i) => detailsTable(c.rows(i), drawingLink(i))),
      button(c.action.href, c.action.label),
      linkFallback(c.action.href),
    ].join(""),
    footerNote,
  });

  const text = [
    `Hi ${ctx.recipientName},`,
    c.intro,
    ...items.map((i) =>
      [
        ...c
          .rows(i)
          .filter(([, v]) => v)
          .map(([k, v]) => `${k}: ${v}`),
        drawingLink(i),
      ].join("\n")
    ),
    `${c.action.label}: ${c.action.href}`,
    footerNote,
  ].join("\n\n");

  return { subject: c.subject, html, text };
}
