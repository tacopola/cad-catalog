import type { Role } from "../db/schema";

// Lowest to highest. A higher role can do everything a lower one can
export const ROLES: readonly Role[] = ["viewer", "uploader", "approver", "controller"];

export const atLeast = (role: Role | null | undefined, min: Role) =>
  role != null && ROLES.indexOf(role) >= ROLES.indexOf(min);
