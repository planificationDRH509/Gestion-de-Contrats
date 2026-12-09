import React, { useEffect, useMemo } from "react";
import { BrowserRouter } from "react-router-dom";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { registerSW } from "virtual:pwa-register";
import { AppRoutes } from "./router";
import { AuthProvider } from "../features/auth/auth";
import { ThemeProvider } from "./providers/ThemeProvider";
import { cachePersister } from "./persistence";
import type { ReactNode } from "react";
import { TooltipLayer } from "./ui/TooltipLayer";

type ErrorBoundaryState = {
  hasError: boolean;
  message: string;
};

class AppErrorBoundary extends React.Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Erreur inattendue."
    };
  }

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "24px",
          textAlign: "center",
          fontFamily: "Inter, sans-serif",
          background: "var(--bg)",
          color: "var(--ink)"
        }}
      >
        <section>
          <h1 style={{ marginBottom: "12px" }}>Erreur de chargement</h1>
          <p style={{ marginBottom: "8px" }}>
            L'application a rencontre une erreur au demarrage.
          </p>
          <p style={{ opacity: 0.8 }}>{this.state.message}</p>
        </section>
      </main>
    );
  }
}

export function App({ database, storageReady }: { database: Promise<void>; storageReady: boolean }) {
  const queryClient = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            gcTime: 1000 * 60 * 60 * 24 * 30, // Persist in memory for 30 days
            staleTime: 1000 * 60 * 60, // Data is fresh for 1 hour (less noise)
            retry: 1,
            refetchOnWindowFocus: false,
            // Try to fetch/mutate even if offline, pause and queue if it fails due to network
            networkMode: 'offlineFirst', 
          },
          mutations: {
            networkMode: 'offlineFirst',
          }
        },
      }),
    []
  );
  const basename = import.meta.env.BASE_URL;
  const persister = useMemo(() => ({
    ...cachePersister,
    // React Query can resume restored mutations on reconnect. Keep its cache empty until the vault opens.
    restoreClient: () => database.then(() => cachePersister.restoreClient(), () => undefined)
  }), [database]);

  useEffect(() => {
    registerSW({ immediate: true });
  }, []);

  return (
    <AppErrorBoundary>
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{
          persister,
          maxAge: 1000 * 60 * 60 * 24 * 7, // Persist for 7 days
          buster: "v1",
          dehydrateOptions: {
            // Personal tasks must never be written to the shared offline cache.
            shouldDehydrateQuery: (query) =>
              query.queryKey[0] !== "private_tasks" &&
              query.queryKey[0] !== "task_recipients" &&
              query.queryKey[0] !== "restrictions-device" &&
              query.queryKey[0] !== "restrictions-sync"
          }
        }}
        onSuccess={() => { void database.then(() => queryClient.resumePausedMutations(), () => undefined); }}
      >
        <ThemeProvider>
          <AuthProvider database={database} storageReady={storageReady}>
            <BrowserRouter basename={basename}>
              <AppRoutes storageReady={storageReady} />
              <TooltipLayer />
            </BrowserRouter>
          </AuthProvider>
        </ThemeProvider>
      </PersistQueryClientProvider>
    </AppErrorBoundary>
  );
}
