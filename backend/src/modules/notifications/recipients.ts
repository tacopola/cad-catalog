import type { Role } from "../../db/schema";

export type NotificationKind =
  "review_requested" | "returned" | "issued" | "voided" | "stamp_failed";

export interface Member {
  userId: string;
  role: Role;
  notify: boolean;
  isActive: boolean;
}

export interface RecipientInput {
  kind: NotificationKind;
  // Who did it (null for system events)
  actorId: string | null;
  uploaderId: string | null;
  // For voided: whether the revision had been issued (site staff may hold prints of it)
  wasIssued: boolean;
  members: Member[];
}

const STAFF: Role[] = ["uploader", "approver", "controller"];

// Who gets an email for an event. Never the actor, inactive users, or muted members.
// Viewers only hear about revisions they can see (issued, or withdrawn after being issued)
export function selectRecipients(input: RecipientInput): string[] {
  const eligible = input.members.filter(
    (m) => m.isActive && m.notify && m.userId !== input.actorId
  );
  const pick = (test: (m: Member) => boolean) => eligible.filter(test).map((m) => m.userId);
  switch (input.kind) {
    case "review_requested":
      return pick((m) => m.role === "approver" || m.role === "controller");
    case "returned":
      return pick((m) => m.userId === input.uploaderId && STAFF.includes(m.role));
    case "issued":
      return pick(() => true);
    case "voided":
      return input.wasIssued
        ? pick(() => true)
        : pick((m) => m.userId === input.uploaderId && STAFF.includes(m.role));
    case "stamp_failed":
      return pick((m) => m.role === "controller");
  }
}

export const KIND_BY_EVENT: Record<string, NotificationKind> = {
  "revision.submitted": "review_requested",
  "revision.returned": "returned",
  "revision.issued": "issued",
  "revision.voided": "voided",
  "stamp.failed": "stamp_failed",
};
