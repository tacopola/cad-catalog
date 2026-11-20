import { Router } from "express";
import { asc, eq } from "drizzle-orm";
import { db } from "../../db";
import { disciplines, drawingTypes } from "../../db/schema";

const router = Router();

// Seeded code lists (no admin screens in the MVP)
router.get("/lookups", async (_req, res) => {
  const [d, t] = await Promise.all([
    db
      .select()
      .from(disciplines)
      .where(eq(disciplines.isActive, true))
      .orderBy(asc(disciplines.sortOrder)),
    db
      .select()
      .from(drawingTypes)
      .where(eq(drawingTypes.isActive, true))
      .orderBy(asc(drawingTypes.sortOrder)),
  ]);
  res.json({ disciplines: d, drawingTypes: t });
});

export default router;
