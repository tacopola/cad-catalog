import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { env } from "../config/env";
import { logger } from "../lib/logger";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

export const pool = new pg.Pool({ connectionString: env.DATABASE_URL });

const base: Database = drizzle(pool, { schema });

interface TxContext {
  tx: Database;
  // Raw client of the transaction, for pg-boss to enqueue jobs inside it
  client: pg.PoolClient;
  afterCommit: (() => unknown)[];
}
const current = new AsyncLocalStorage<TxContext>();

// Inside inTransaction (every API request), the request's transaction.
// Elsewhere (jobs, scripts, tests), the pool
export const db: Database = new Proxy(base, {
  get(target, prop) {
    const tx = current.getStore()?.tx ?? target;
    const value = Reflect.get(tx, prop, tx);
    return typeof value === "function" ? value.bind(tx) : value;
  },
});

// pg-boss executor: inside a request, the job row is written in the request's
// transaction, so it exists only if the change commits
export function currentExecutor() {
  const ctx = current.getStore();
  return ctx
    ? { executeSql: (text: string, values: unknown[]) => ctx.client.query(text, values) }
    : undefined;
}

// Runs after the request's transaction commits (or right away outside one).
// Failures are logged, never thrown: a side effect must not undo a user action
export function afterCommit(fn: () => unknown) {
  const ctx = current.getStore();
  if (ctx) ctx.afterCommit.push(fn);
  else void runSafely(fn);
}

async function runSafely(fn: () => unknown) {
  try {
    await fn();
  } catch (err) {
    logger.error({ err }, "after-commit task failed");
  }
}

// One connection runs one query at a time. Services fire queries in parallel
// (Promise.all), which inside a transaction all share one connection, so queue them
function oneQueryAtATime(client: pg.PoolClient): pg.PoolClient {
  let queue: Promise<unknown> = Promise.resolve();
  const query = (...args: unknown[]) => {
    const run = queue.then(() => (client.query as (...a: unknown[]) => Promise<unknown>)(...args));
    queue = run.catch(() => undefined);
    return run;
  };
  return Object.assign(Object.create(client), { query });
}

// Runs fn in one transaction; `db` is that transaction inside it
export async function inTransaction<T>(fn: () => Promise<T>): Promise<T> {
  const client = oneQueryAtATime(await pool.connect());
  const hooks: (() => unknown)[] = [];
  let failed: Error | undefined;
  try {
    const result = await drizzle(client, { schema }).transaction((tx) =>
      current.run({ tx: tx as unknown as Database, client, afterCommit: hooks }, fn)
    );
    for (const hook of hooks) await runSafely(hook);
    return result;
  } catch (err) {
    failed = err as Error;
    throw err;
  } finally {
    // After a failure, drop the connection rather than reuse it
    client.release(failed);
  }
}

// A savepoint inside the current transaction: if fn throws, only its writes are undone.
// Must run inside inTransaction (every request and job does)
export const savepoint = <T>(fn: () => Promise<T>): Promise<T> => db.transaction(() => fn());
