import { z } from "zod";
import { newPasswordSchema } from "../../lib/passwords";

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().max(128),
  newPassword: newPasswordSchema,
});

// Accepting an invite or using a reset link
export const setPasswordSchema = z.object({
  token: z.string().min(20).max(100),
  password: newPasswordSchema,
});
