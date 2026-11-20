import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { ApiError, onUnauthorized } from "@/lib/api";
import { currentUserKey } from "@/features/auth/api";
import { ConfirmProvider } from "@/components/shared/ConfirmDialog";
import { AppRoutes } from "./routes";
// Barlow, same as the dashboard app, served from this site (no Google Fonts request)
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/barlow/800.css";
import "./index.css";

// A 401 means the session ended: clear the user and AppLayout sends them to /login
const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (err) => {
      if (err instanceof ApiError && err.status === 401)
        queryClient.setQueryData(currentUserKey, null);
    },
  }),
  defaultOptions: {
    queries: { retry: (count, err) => !(err instanceof ApiError) && count < 2 },
  },
});

// Any 401 (a query, a button, an upload) means the session is gone: back to sign-in
onUnauthorized(() => queryClient.setQueryData(currentUserKey, null));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ConfirmProvider>
          <AppRoutes />
        </ConfirmProvider>
      </BrowserRouter>
      <Toaster richColors position="top-center" />
    </QueryClientProvider>
  </StrictMode>
);
