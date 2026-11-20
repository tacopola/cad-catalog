import PgBoss from "pg-boss";
import { env } from "../config/env";
import { currentExecutor } from "../db";
import { logger } from "../lib/logger";

export const QUEUES = {
  pdfValidate: "pdf.validate",
  stamp: "revision.stamp",
  flush: "notifications.flush",
  cleanup: "uploads.cleanup",
  prune: "sessions.prune",
} as const;

export const boss = new PgBoss({ connectionString: env.DATABASE_URL });
boss.on("error", (err) => logger.error({ err }, "pg-boss error"));

let started: Promise<void> | undefined;

// Creates pg-boss's schema and the queues. Safe to call more than once
export function startBoss() {
  started ??= (async () => {
    await boss.start();
    // Three attempts in all, then the handler records the failure
    await boss.createQueue(QUEUES.stamp, { name: QUEUES.stamp, retryLimit: 2, retryDelay: 30 });
    await boss.createQueue(QUEUES.pdfValidate, {
      name: QUEUES.pdfValidate,
      retryLimit: 2,
      retryDelay: 30,
    });
    for (const name of [QUEUES.flush, QUEUES.cleanup, QUEUES.prune])
      await boss.createQueue(name, { name, retryLimit: 0 });
  })();
  return started;
}

// Inside a request, the job is written in the request's transaction: it exists
// only if the change commits, and workers see it only after the commit
export function enqueue(name: string, data: object) {
  return boss.send(name, data, { db: currentExecutor() });
}
