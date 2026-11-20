import { z } from "zod";

const sha256 = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/, "SHA-256 must be 64 hex characters")
  .transform((s) => s.toLowerCase());

export const declaredFileSchema = z.object({
  kind: z.enum(["pdf", "dwg", "xref_zip"]),
  originalName: z.string().trim().min(1).max(255),
  sizeBytes: z.number().int().positive(),
  sha256,
});

const code = z.string().trim().toUpperCase().min(1);
const title = z.string().trim().min(1).max(300);

export const uploadTargetSchema = z.union([
  z.object({
    kind: z.literal("new"),
    origin: z.literal("in_house"),
    disciplineCode: code,
    typeCode: code,
    level: code,
    title,
  }),
  z.object({
    kind: z.literal("new"),
    origin: z.literal("consultant"),
    partyId: z.uuid(),
    drawingNo: code,
    disciplineCode: code,
    title,
  }),
  z.object({ kind: z.literal("existing"), drawingId: z.uuid() }),
]);

export const changeNote = z.string().trim().min(3, "Change note: at least 3 characters").max(500);

export const uploadItemSchema = z.object({
  clientRef: z.string().max(100),
  target: uploadTargetSchema,
  revCode: code.optional(),
  changeNote,
  files: z.array(declaredFileSchema).min(1).max(3),
});

// Items are checked one by one, so one bad row doesn't fail the others
export const startUploadsSchema = z.object({ items: z.array(z.unknown()).min(1).max(50) });

export type UploadItem = z.infer<typeof uploadItemSchema>;
export type DeclaredUpload = z.infer<typeof declaredFileSchema>;
