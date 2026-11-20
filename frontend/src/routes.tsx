import { Navigate, Route, Routes } from "react-router";
import { AppLayout } from "@/layouts/AppLayout";
import { useSessionUser } from "@/features/auth/api";
import { LoginPage } from "@/features/auth/LoginPage";
import { ChangePasswordPage } from "@/features/auth/ChangePasswordPage";
import { SetPasswordPage } from "@/features/auth/SetPasswordPage";
import { ProjectsPage } from "@/features/projects/ProjectsPage";
import { ProjectSettingsPage } from "@/features/projects/ProjectSettingsPage";
import { RegisterPage } from "@/features/drawings/RegisterPage";
import { DrawingPage } from "@/features/drawings/DrawingPage";
import { UploadPage } from "@/features/upload/UploadPage";
import { BulkUploadPage } from "@/features/upload/BulkUploadPage";
import { ReviewsPage } from "@/features/reviews/ReviewsPage";
import { UsersPage } from "@/features/admin/UsersPage";
import { PartiesPage } from "@/features/admin/PartiesPage";
import { CheckPage } from "@/features/check/CheckPage";

function AdminOnly({ children }: { children: React.ReactNode }) {
  return useSessionUser().isAdmin ? children : <Navigate to="/projects" replace />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      {/* Emailed links: no session needed */}
      <Route path="/accept-invite" element={<SetPasswordPage key="invite" mode="invite" />} />
      <Route path="/reset-password" element={<SetPasswordPage key="reset" mode="reset" />} />
      {/* Opened from a QR code on a print: no sign-in, no app chrome */}
      <Route path="/check/:token" element={<CheckPage />} />

      <Route element={<AppLayout />}>
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/projects/:projectId" element={<RegisterPage />} />
        <Route path="/projects/:projectId/upload" element={<UploadPage />} />
        <Route path="/projects/:projectId/bulk-upload" element={<BulkUploadPage />} />
        <Route path="/projects/:projectId/settings" element={<ProjectSettingsPage />} />
        <Route path="/drawings/:drawingId" element={<DrawingPage />} />
        <Route path="/reviews" element={<ReviewsPage />} />
        <Route path="/account/password" element={<ChangePasswordPage />} />
        <Route
          path="/admin/users"
          element={
            <AdminOnly>
              <UsersPage />
            </AdminOnly>
          }
        />
        <Route
          path="/admin/parties"
          element={
            <AdminOnly>
              <PartiesPage />
            </AdminOnly>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/projects" replace />} />
    </Routes>
  );
}
