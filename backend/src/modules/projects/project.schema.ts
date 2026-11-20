import { z } from "zod";
import { memberRole, projectStatus, stampPosition } from "../../db/schema";

export const createProjectSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,12}$/, "Project code: 2 to 12 letters or digits"),
  name: z.string().trim().min(1).max(200),
});

export const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  status: z.enum(projectStatus.enumValues).optional(),
  allowSelfApproval: z.boolean().optional(),
  stampPosition: z.enum(stampPosition.enumValues).optional(),
});

export const memberParams = z.object({ id: z.uuid(), userId: z.uuid() });

export const putMemberSchema = z.object({
  role: z.enum(memberRole.enumValues).optional(),
  notify: z.boolean().optional(),
});

export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type PutMemberInput = z.infer<typeof putMemberSchema>;
