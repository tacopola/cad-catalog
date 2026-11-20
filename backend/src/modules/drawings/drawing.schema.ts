import { z } from "zod";
import { drawingOrigin, revisionStatus } from "../../db/schema";
import { LEVEL_RE } from "../../lib/naming";

export const registerQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  discipline: z.string().trim().toUpperCase().max(10).optional(),
  status: z.enum(revisionStatus.enumValues).optional(),
  origin: z.enum(drawingOrigin.enumValues).optional(),
  view: z.enum(["current", "all"]).default("current"),
  sort: z
    .enum([
      "drawingNo",
      "-drawingNo",
      "title",
      "-title",
      "issuedAt",
      "-issuedAt",
      "discipline",
      "-discipline",
    ])
    .default("drawingNo"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type RegisterQuery = z.infer<typeof registerQuerySchema>;

export const updateDrawingSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  disciplineCode: z.string().trim().toUpperCase().optional(),
  typeCode: z.string().trim().toUpperCase().optional(),
  level: z
    .string()
    .trim()
    .toUpperCase()
    .regex(LEVEL_RE, "Level: 1 to 4 letters or digits")
    .optional(),
});

export type UpdateDrawingInput = z.infer<typeof updateDrawingSchema>;

export const eventsQuerySchema = z.object({
  before: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const nextRevQuerySchema = z.object({ drawingId: z.uuid() });
