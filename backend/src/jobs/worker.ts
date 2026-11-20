import { inTransaction } from "../db";
import { logger } from "../lib/logger";
import * as authRepository from "../modules/auth/auth.repository";
import * as fileService from "../modules/files/file.service";
import * as notificationService from "../modules/notifications/notification.service";
import { cleanupUploads } from "../modules/revisions/cleanup.service";
import { stampFailed, stampRevision } from "../modules/revisions/stamp.service";
import { boss, QUEUES, startBoss } from "./boss";

// Workers run in the API process (MVP). Each job runs in one transaction, like a request.
// Jobs are idempotent: running one twice changes nothing the second time
export async function startWorkers(timeZone: string) {
  await startBoss();

  // One stamp at a time: pdf-lib holds the whole document in memory
  await boss.work<{ revisionId: string }>(
    QUEUES.stamp,
    { batchSize: 1, includeMetadata: true },
    async ([job]) => {
      try {
        await inTransaction(() => stampRevision(job.data.revisionId));
      } catch (err) {
        logger.warn(
          { err, revisionId: job.data.revisionId, attempt: job.retryCount + 1 },
          "stamping failed"
        );
        if (job.retryCount >= job.retryLimit)
          await inTransaction(() =>
            stampFailed(job.data.revisionId, String((err as Error).message ?? err))
          );
        throw err;
      }
    }
  );

  await boss.work<{ fileId: string }>(QUEUES.pdfValidate, { batchSize: 1 }, async ([job]) => {
    await inTransaction(() => fileService.validatePdf(job.data.fileId));
  });

  await boss.work(QUEUES.flush, async () => {
    await inTransaction(() => notificationService.flush());
  });
  await boss.work(QUEUES.cleanup, async () => {
    const result = await inTransaction(() => cleanupUploads());
    if (result.removedFiles) logger.info(result, "upload cleanup");
  });
  await boss.work(QUEUES.prune, async () => {
    await inTransaction(() => authRepository.deleteExpiredSessions(new Date()));
  });

  await boss.schedule(QUEUES.flush, "* * * * *", {}, { tz: timeZone });
  await boss.schedule(QUEUES.cleanup, "7 * * * *", {}, { tz: timeZone });
  await boss.schedule(QUEUES.prune, "30 3 * * *", {}, { tz: timeZone });
}
