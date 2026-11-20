import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { notFound } from "../../lib/errors";
import { requireAdmin } from "../../middleware/auth.middleware";
import * as partyRepository from "./party.repository";
import { createPartySchema, updatePartySchema } from "./party.schema";

// Plain CRUD with no rules beyond validation, so no service layer
const router = Router();

router.get("/parties", async (_req: Request, res: Response) => {
  res.json(await partyRepository.list());
});

router.post("/parties", requireAdmin, async (req: Request, res: Response) => {
  res.status(201).json(await partyRepository.create(createPartySchema.parse(req.body)));
});

router.patch("/parties/:id", requireAdmin, async (req: Request, res: Response) => {
  const { id } = z.object({ id: z.uuid() }).parse(req.params);
  const party = await partyRepository.update(id, updatePartySchema.parse(req.body));
  if (!party) throw notFound("Party not found.");
  res.json(party);
});

export default router;
