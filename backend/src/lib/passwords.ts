import { hash, verify, type Algorithm } from "@node-rs/argon2";
import { z } from "zod";

// Argon2id, OWASP minimum (19 MiB, 2 passes, 1 lane). The parameters are stored
// in each hash, so they can be raised later without breaking old hashes.
// algorithm 2 = Argon2id (a const enum, which isolatedModules can't import as a value)
const OPTIONS = { algorithm: 2 as Algorithm, memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export const newPasswordSchema = z
  .string()
  .min(12, "Password must be at least 12 characters")
  .max(128, "Password must be at most 128 characters");

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

// Used when there's no account (or no password yet), so timing doesn't reveal it
let dummyHash: Promise<string> | undefined;

export async function checkPassword(stored: string | null | undefined, password: string) {
  if (!stored) {
    dummyHash ??= hashPassword("no-such-account-placeholder");
    await verify(await dummyHash, password);
    return false;
  }
  return verify(stored, password);
}
