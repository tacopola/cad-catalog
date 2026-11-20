import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  mustChangePassword: boolean;
}

export const currentUserKey = ["auth", "me"] as const;

// Signed-in user, or null
export function useCurrentUser() {
  return useQuery({
    queryKey: currentUserKey,
    queryFn: async () => {
      try {
        return await api<CurrentUser>("/auth/me");
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: Infinity,
    retry: false,
  });
}

export function useSessionUser(): CurrentUser {
  const { data } = useCurrentUser();
  if (!data) throw new Error("useSessionUser used outside the signed-in layout");
  return data;
}

export function useAuthActions() {
  const queryClient = useQueryClient();
  const signedIn = (user: CurrentUser) => {
    // Drop anything cached from the previous user
    queryClient.clear();
    queryClient.setQueryData(currentUserKey, user);
  };
  return {
    async login(email: string, password: string) {
      signedIn(
        await api<CurrentUser>("/auth/login", { method: "POST", body: { email, password } })
      );
    },
    async changePassword(currentPassword: string, newPassword: string) {
      signedIn(
        await api<CurrentUser>("/auth/change-password", {
          method: "POST",
          body: { currentPassword, newPassword },
        })
      );
    },
    async logout() {
      await api("/auth/logout", { method: "POST" });
      queryClient.clear();
      queryClient.setQueryData(currentUserKey, null);
    },
  };
}
