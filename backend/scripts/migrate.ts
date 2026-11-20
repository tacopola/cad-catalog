import "dotenv/config";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import PgBoss from "pg-boss";

// Run before a new version starts, never at boot. Also creates pg-boss's schema
const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL must be set");

async function main() {
  const pool = new pg.Pool({ connectionString: url });
  console.log("Running migrations...");
  await migrate(drizzle(pool), {
    migrationsFolder: path.resolve(import.meta.dirname, "../src/db/migrations"),
  });
  await pool.end();
  const boss = new PgBoss({ connectionString: url, supervise: false, schedule: false });
  await boss.start();
  await boss.stop({ graceful: false });
  console.log("Migrations complete.");
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
