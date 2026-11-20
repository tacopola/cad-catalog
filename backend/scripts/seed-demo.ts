// Demo data for trying the app: two projects, parties, and one user per role.
// Safe to run again. Run: npm run db:seed-demo  (after npm run db:seed)
import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { db, pool } from "../src/db";
import { parties, projectMembers, projects, users, type Role } from "../src/db/schema";
import { hashPassword } from "../src/lib/passwords";

const PASSWORD = "demo-password-123";

const PROJECTS = [
  { code: "P2401", name: "Marina Tower Residences" },
  { code: "P2402", name: "Jurong Logistics Hub" },
];

const PARTIES = [
  { name: "Arkitek Design Studio", type: "consultant" as const, email: "docs@arkitek.example" },
  { name: "Structura Engineers", type: "consultant" as const, email: "drawings@structura.example" },
  { name: "MEP Consult Pte Ltd", type: "consultant" as const, email: "issue@mepconsult.example" },
  { name: "Harbour Properties", type: "client" as const, email: "pm@harbour.example" },
  {
    name: "Allied Steel Works",
    type: "subcontractor" as const,
    email: "office@alliedsteel.example",
  },
];

// Same roles on both projects
const PEOPLE: { name: string; email: string; role: Role }[] = [
  { name: "Sarah Ong", email: "sarah@demo.local", role: "controller" },
  { name: "Maria Tan", email: "maria@demo.local", role: "approver" },
  { name: "Ken Lim", email: "ken@demo.local", role: "uploader" },
  { name: "Raj Kumar", email: "raj@demo.local", role: "viewer" },
];

async function main() {
  const passwordHash = await hashPassword(PASSWORD);

  for (const p of PARTIES) {
    const [exists] = await db.select().from(parties).where(eq(parties.name, p.name));
    if (!exists) await db.insert(parties).values(p);
  }

  const projectIds = [];
  for (const p of PROJECTS) {
    await db.insert(projects).values(p).onConflictDoNothing();
    const [row] = await db.select().from(projects).where(eq(projects.code, p.code));
    projectIds.push(row.id);
  }

  for (const person of PEOPLE) {
    await db
      .insert(users)
      .values({ name: person.name, email: person.email, passwordHash, mustChangePassword: false })
      .onConflictDoNothing();
    const [user] = await db.select().from(users).where(eq(users.email, person.email));
    for (const projectId of projectIds) {
      const [member] = await db
        .select()
        .from(projectMembers)
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, user.id)));
      if (!member)
        await db.insert(projectMembers).values({ projectId, userId: user.id, role: person.role });
    }
  }

  console.log("Demo data ready. Every demo user's password:", PASSWORD);
  for (const p of PEOPLE) console.log(`  ${p.email.padEnd(20)} ${p.role}`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
