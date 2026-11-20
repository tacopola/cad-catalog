import { Navigate, Outlet } from "react-router";
import { useCurrentUser } from "@/features/auth/api";
import { ChangePasswordPage } from "@/features/auth/ChangePasswordPage";
import { AppShell } from "./AppShell";

// Signed-in pages. A temporary password must be changed before anything else
export function AppLayout() {
  const { data: user, isPending } = useCurrentUser();
  if (isPending) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (user.mustChangePassword) return <ChangePasswordPage forced />;
  return (
    <AppShell user={user}>
      <Outlet />
    </AppShell>
  );
}
