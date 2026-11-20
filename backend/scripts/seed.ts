import "dotenv/config";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db";
import { disciplines, drawingTypes, users } from "../src/db/schema";
import { hashPassword, newPasswordSchema } from "../src/lib/passwords";

// Lookups (idempotent) and the first admin from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD
const DISCIPLINES = [
  ["AR", "Architectural"],
  ["ST", "Structural"],
  ["ME", "Mechanical"],
  ["EL", "Electrical"],
  ["PL", "Plumbing and sanitary"],
  ["FP", "Fire protection"],
  ["CV", "Civil"],
];
const TYPES = [
  ["SD", "Shop drawing"],
  ["CD", "Coordination drawing"],
  ["AB", "As-built"],
  ["SK", "Sketch"],
];

async function main() {
  for (const [i, [code, name]] of DISCIPLINES.entries())
    await db.insert(disciplines).values({ code, name, sortOrder: i }).onConflictDoNothing();
  for (const [i, [code, name]] of TYPES.entries())
    await db.insert(drawingTypes).values({ code, name, sortOrder: i }).onConflictDoNothing();
  console.log("Lookups seeded.");

  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!email || !password) {
    console.log("SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set: no admin created.");
  } else if ((await db.select().from(users).where(eq(users.email, email))).length) {
    console.log(`Admin ${email} already exists.`);
  } else {
    newPasswordSchema.parse(password);
    await db.insert(users).values({
      email,
      name: "Administrator",
      passwordHash: await hashPassword(password),
      isAdmin: true,
      mustChangePassword: true,
    });
    console.log(`Admin ${email} created. They must change the password at first sign-in.`);
  }
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
