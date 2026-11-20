import type { NextFunction, Request, Response } from "express";
import { inTransaction } from "../db";
import { logger } from "../lib/logger";

class RolledBack extends Error {}

// Runs the rest of the request in one transaction, so a change and its audit entry
// are saved together or not at all. The response is held until the transaction
// commits, so the browser's next request always sees what this one wrote.
// Any error response (4xx or 5xx) rolls back, so a half-done change is never saved
export function requestTransaction(req: Request, res: Response, next: NextFunction) {
  const end = res.end.bind(res) as (...args: unknown[]) => Response;
  let endArgs: unknown[] = [];
  let responded!: () => void;
  const done = new Promise<void>((resolve) => (responded = resolve));
  res.end = ((...args: unknown[]) => {
    endArgs = args;
    responded();
    return res;
  }) as Response["end"];

  inTransaction(async () => {
    next();
    await done;
    if (res.statusCode >= 400) throw new RolledBack();
  })
    .then(() => end(...endArgs))
    .catch((err) => {
      if (err instanceof RolledBack) return end(...endArgs);
      // BEGIN or COMMIT failed: nothing was saved, so don't report success
      logger.error({ err, method: req.method, url: req.originalUrl }, "transaction failed");
      res.end = end as Response["end"];
      if (res.headersSent) return end();
      res.removeHeader("Content-Length");
      res.removeHeader("ETag");
      res.status(500).json({ error: { code: "internal", message: "Internal server error" } });
    });
}
