import { and, eq, inArray, lt } from "drizzle-orm";
import { db } from "../../db";
import { files } from "../../db/schema";
import { discard } from "./draft.service";
import * as revisionRepository from "./revision.repository";

const STALE_MS = 24 * 60 * 60 * 1000;

// Hourly: drop file rows still pending after 24 hours. A never-submitted draft left with
// no files is discarded (its drawing too, if that was the only revision)
export async function cleanupUploads(now = new Date()) {
  const stale = await db
    .delete(files)
    .where(
      and(eq(files.status, "pending"), lt(files.createdAt, new Date(now.getTime() - STALE_MS)))
    )
    .returning({ revisionId: files.revisionId });
  const revisionIds = [...new Set(stale.map((f) => f.revisionId))];
  let discarded = 0;
  for (const revisionId of revisionIds) {
    const left = await db
      .select({ id: files.id })
      .from(files)
      .where(inArray(files.revisionId, [revisionId]));
    if (left.length) continue;
    const row = await revisionRepository.findWithDrawing(revisionId);
    if (
      !row ||
      row.revision.status !== "draft" ||
      (await revisionRepository.wasSubmitted(revisionId))
    )
      continue;
    await discard(row.project.id, null, row);
    discarded += 1;
  }
  return { removedFiles: stale.length, discarded };
}
