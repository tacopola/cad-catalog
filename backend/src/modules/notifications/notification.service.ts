import { env } from "../../config/env";
import { logger } from "../../lib/logger";
import { mailer } from "../../lib/mailer";
import { buildEmail, type EmailItem } from "./email-templates";
import * as notificationRepository from "./notification.repository";
import { KIND_BY_EVENT, type NotificationKind, selectRecipients } from "./recipients";

const MAX_ATTEMPTS = 3;

// One pending row per recipient. Runs in the same transaction as the event,
// so the outbox and the change are saved together
export async function enqueueForEvent(eventId: string) {
  const found = await notificationRepository.findEvent(eventId);
  if (!found) return;
  const { event } = found;
  const kind = KIND_BY_EVENT[event.type];
  if (!kind) return;
  const members = await notificationRepository.membersOf(event.projectId);
  const userIds = selectRecipients({
    kind,
    actorId: event.userId,
    uploaderId: found.uploadedBy,
    wasIssued: Boolean(found.issuedAt),
    members,
  });
  await notificationRepository.insertMany(
    userIds.map((userId) => ({ userId, projectId: event.projectId, eventId, kind }))
  );
}

type PendingRow = Awaited<ReturnType<typeof notificationRepository.pending>>[number];

const itemOf = (r: PendingRow): EmailItem => {
  const meta = r.meta as Record<string, string | undefined>;
  return {
    drawingId: r.drawingId,
    drawingNo: meta.drawingNo ?? "",
    revCode: meta.revCode ?? "",
    title: r.title,
    changeNote: r.changeNote,
    note: meta.note ?? null,
    supersededRevCode: meta.supersededRevCode ?? null,
    uploaderName: r.uploaderName,
    actorName: r.actorName,
  };
};

// Groups pending rows by user, project and kind into one email each. Issue emails wait
// until the oldest row is ISSUE_BATCH_MINUTES old, so a batch of issues is one email
export async function flush(now = new Date()) {
  const rows = await notificationRepository.pending();
  const groups = new Map<string, PendingRow[]>();
  for (const r of rows) {
    const key = `${r.userId}|${r.projectId}|${r.kind}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  let sent = 0;
  for (const group of groups.values()) {
    const { kind, email, userActive, projectId, projectCode, projectName, recipientName } =
      group[0];
    const ids = group.map((r) => r.id);
    if (!userActive) {
      await notificationRepository.markSkipped(ids, "user deactivated");
      continue;
    }
    const oldest = group[0].createdAt.getTime();
    if (kind === "issued" && now.getTime() - oldest < env.ISSUE_BATCH_MINUTES * 60_000) continue;
    try {
      await mailer.send({
        to: email,
        ...buildEmail(
          kind as NotificationKind,
          { project: { id: projectId, code: projectCode, name: projectName }, recipientName },
          group.map(itemOf)
        ),
      });
      await notificationRepository.markSent(ids);
      sent += 1;
    } catch (err) {
      logger.warn({ err, kind }, "notification email failed");
      await notificationRepository.markFailedAttempt(
        ids,
        String((err as Error).message ?? err),
        MAX_ATTEMPTS
      );
    }
  }
  return sent;
}
