import { badRequest, conflict, notFound } from "../../lib/errors";
import * as authRepository from "../auth/auth.repository";
import * as authService from "../auth/auth.service";
import * as userRepository from "./user.repository";
import type { CreateUserInput, UpdateUserInput } from "./user.schema";

export const list = () => userRepository.list();

async function getOrThrow(id: string) {
  const user = await userRepository.findById(id);
  if (!user) throw notFound("User not found.");
  return user;
}

// Creates the account without a password and emails an invite to set one.
// inviteSent false: the email failed; "Resend invite" tries again
export async function create(input: CreateUserInput) {
  if (await userRepository.findByEmail(input.email))
    throw conflict("duplicate", "A user with this email already exists.");
  const user = await userRepository.create({
    email: input.email,
    name: input.name,
    isAdmin: input.isAdmin,
    passwordHash: null,
    mustChangePassword: false,
  });
  const inviteSent = await authService.sendInvite(user);
  return { ...user, invited: true, inviteSent };
}

export async function resendInvite(id: string) {
  const user = await getOrThrow(id);
  if (user.passwordHash) throw badRequest("This account has already been set up.");
  if (!user.isActive) throw badRequest("Reactivate the account first.");
  return { inviteSent: await authService.sendInvite(user) };
}

// Emails the user a link to choose a new password; admins never see or set passwords
export async function sendPasswordReset(id: string) {
  const user = await getOrThrow(id);
  if (!user.passwordHash)
    throw badRequest("This person hasn't accepted the invite yet. Resend the invite instead.");
  if (!user.isActive) throw badRequest("Reactivate the account first.");
  return { sent: await authService.sendPasswordReset(user) };
}

export async function update(actorId: string, id: string, input: UpdateUserInput) {
  await getOrThrow(id);
  if (id === actorId && (input.isActive === false || input.isAdmin === false))
    throw badRequest("You cannot deactivate yourself or remove your own admin rights.");
  const user = await userRepository.update(id, input);
  // Deactivation signs them out everywhere
  if (input.isActive === false) await authRepository.deleteUserSessions(id);
  return user;
}
