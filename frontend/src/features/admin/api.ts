import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface UserRow {
  id: string;
  email: string;
  name: string;
  isActive: boolean;
  isAdmin: boolean;
  mustChangePassword: boolean;
  // Hasn't accepted the invite yet
  invited: boolean;
  createdAt: string;
}

export const usersKey = ["users"] as const;
export const useUsers = (enabled = true) =>
  useQuery({ queryKey: usersKey, queryFn: () => api<UserRow[]>("/users"), enabled });
