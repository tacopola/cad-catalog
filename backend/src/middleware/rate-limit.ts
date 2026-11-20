import type { NextFunction, Request, Response } from "express";
import { tooMany } from "../lib/errors";

// Fixed-window counter in memory.
// ponytail: per-process; move to Postgres or Redis if the API ever runs more than one instance
export function rateLimit(opts: {
  max: number;
  windowMs: number;
  key: (req: Request) => string[];
}) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, _res: Response, next: NextFunction) => {
    const now = Date.now();
    let limited = false;
    for (const key of opts.key(req)) {
      let hit = hits.get(key);
      if (!hit || hit.resetAt <= now) {
        hit = { count: 0, resetAt: now + opts.windowMs };
        hits.set(key, hit);
      }
      hit.count += 1;
      if (hit.count > opts.max) limited = true;
    }
    if (hits.size > 10_000) for (const [k, h] of hits) if (h.resetAt <= now) hits.delete(k);
    if (limited) throw tooMany();
    next();
  };
}
