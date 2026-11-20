// One plain-language sentence per event, for the activity log
export function describeEvent(e: {
  type: string;
  meta: Record<string, unknown>;
  userName: string | null;
}): string {
  const who = e.userName ?? "Someone";
  const m = e.meta;
  const rev = String(m.revCode ?? "");
  const note = m.note ? `: "${m.note}"` : "";
  switch (e.type) {
    case "revision.created":
      return `${who} uploaded ${rev}${m.newDrawing ? " (new drawing)" : ""}`;
    case "revision.updated":
      return `${who} edited draft ${rev}${m.change ? ` (${m.change})` : ""}`;
    case "revision.discarded":
      return `${who ?? "The system"} discarded draft ${rev}`;
    case "revision.submitted":
      return `${who} sent ${rev} for review`;
    case "revision.returned":
      return `${who} returned ${rev}${note}`;
    case "revision.issued":
      return `${who} issued ${rev}${m.supersededRevCode ? `, superseding ${m.supersededRevCode}` : ""}${
        m.selfApproved ? " (self-approved)" : ""
      }`;
    case "revision.superseded":
      return `${rev} was superseded by ${m.supersededByRevCode ?? "a newer revision"}`;
    case "revision.voided":
      return `${who} withdrew ${rev}${note}`;
    case "stamp.completed":
      return `Stamped PDF of ${rev} is ready`;
    case "stamp.failed":
      return `Stamping the PDF of ${rev} failed`;
    case "file.uploaded":
      return `${who} uploaded the ${kindLabel(m.kind)} of ${rev}`;
    case "file.rejected":
      return `The ${kindLabel(m.kind)} of ${rev} was rejected: ${m.reason ?? "invalid file"}`;
    case "file.downloaded":
      return `${who} ${m.inline ? "viewed" : "downloaded"} the ${kindLabel(m.kind)} of ${rev}`;
    case "qr.checked":
      return `The QR code on ${rev} was scanned`;
    case "drawing.updated":
      return `${who} edited the drawing details`;
    default:
      return `${who}: ${e.type}`;
  }
}

function kindLabel(kind: unknown) {
  return kind === "dwg"
    ? "DWG"
    : kind === "xref_zip"
      ? "xref ZIP"
      : kind === "pdf_stamped"
        ? "stamped PDF"
        : "PDF";
}
