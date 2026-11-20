import { z } from "zod";
import { partyType } from "../../db/schema";

const optionalEmail = z
  .union([z.email().trim().toLowerCase(), z.literal("")])
  .nullish()
  .transform((v) => v || null);

export const createPartySchema = z.object({
  name: z.string().trim().min(1).max(200),
  type: z.enum(partyType.enumValues),
  email: optionalEmail,
});

export const updatePartySchema = createPartySchema.partial().extend({
  isActive: z.boolean().optional(),
});
