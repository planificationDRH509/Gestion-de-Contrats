import { NavigationScope, navigationScope, usePageScroll } from "../../lib/navigationState";
import { useImportReportSync } from "../../features/contracts/useImportReportSync";
import { useDrafts } from "../../features/settings/draftsApi";
import { useState, useEffect, useCallback, useRef } from "react";
import { useMinisters } from "../../features/settings/ministersApi";
import { Outlet, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Sidebar } from "./Sidebar";
import {
  getSupabaseSyncState,
  syncSupabaseOutbox,
  syncSupabaseWorkspace
} from "../../data/supabase/supabaseProvider";
import { useAuth } from "../../features/auth/auth";
import { PendingNifNotifications } from "../../features/lists/PendingListNifs";
import { GlobalContractSearch } from "../components/GlobalContractSearch";
import { SessionLockScreen } from "../../features/auth/SessionLockScreen";
import { flushPrivateTaskOutbox } from "../../features/tasks/privateTaskSync";

const SIDEBAR_KEY = "sidebar-collapsed";
const SIDEBAR_W_KEY = "sidebar-width";
const DEFAULT_W = 280;
const MIN_W = 200;
const MAX_W = 480;

export function AppLayout() {
  useMinisters();
  useImportReportSync();
  useDrafts();
  const { user, isLocked } = useAuth();
  const location = useLocation();
  const queryClient = useQueryClient();
  const mainRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const workspaceId = user?.workspaceId ?? "";
  const isSupabase = (import.meta.env.VITE_DATA_PROVIDER ?? "local") === "supabase";
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === "true";
    } catch {
      return false;
    }
  });

  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_W_KEY);
      return saved ? parseInt(saved, 10) : DEFAULT_W;
    } catch {
      return DEFAULT_W;
    }
  });

  const [isResizing, setIsResizing] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [syncState, setSyncState] = useState(() => getSupabaseSyncState(workspaceId));
  const synchronizationRunning = useRef(false);
  const forcedSynchronizationPending = useRef(false);
  const synchronizationNeedsRetry = useRef(false);

  useEffect(() => {
    if (!isSupabase || !user?.taskSessionToken || isLocked) return;
    const currentUser = { id: user.id, taskSessionToken: user.taskSessionToken };
    const flush = async () => {
      if (!navigator.onLine) return;
      try {
        if (await flushPrivateTaskOutbox(currentUser)) {
          await queryClient.invalidateQueries({ queryKey: ["private_tasks", currentUser.id] });
        }
      } catch (error) { console.error("Synchronisation des tâches impossible.", error); }
    };
    let queuedTimer: number | undefined;
    const queued = () => {
      window.clearTimeout(queuedTimer);
      queuedTimer = window.setTimeout(() => void flush(), 300);
    };
    const timer = window.setInterval(() => void flush(), 30_000);
    window.addEventListener("contribution-private-task-queued", queued);
    window.addEventListener("online", flush);
    void flush();
    return () => {
      window.clearInterval(timer); window.clearTimeout(queuedTimer);
      window.removeEventListener("online", flush);
      window.removeEventListener("contribution-private-task-queued", queued);
    };
  }, [isSupabase, isLocked, user?.id, user?.taskSessionToken, queryClient]);

  useEffect(() => {
    if (!isSupabase || isLocked || !user?.taskSessionToken) return;
    let timer: number;
    const queued = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["import-report-sync", workspaceId, user.id] });
      }, 500);
    };
    window.addEventListener("import-report-changed", queued);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("import-report-changed", queued);
    };
  }, [isSupabase, isLocked, workspaceId, user?.id, user?.taskSessionToken, queryClient]);

  const refreshSyncState = useCallback(() => {
    setIsOnline(navigator.onLine);
    setSyncState(getSupabaseSyncState(workspaceId));
  }, [workspaceId]);

  const synchronize = useCallback(async (force = false, verify = false) => {
    if (!isSupabase || !workspaceId || !navigator.onLine) {
      refreshSyncState();
      return;
    }
    if (synchronizationRunning.current) {
      if (force) forcedSynchronizationPending.current = true;
      return;
    }
    synchronizationRunning.current = true;
    try {
      // Upload first; a failure downloading the full snapshot must not hide ACKs.
      const hadPendingChanges = getSupabaseSyncState(workspaceId).pendingCount > 0;
      await syncSupabaseOutbox();
      if (hadPendingChanges) void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["contracts"] }),
        queryClient.invalidateQueries({ queryKey: ["contract"] }),
        queryClient.invalidateQueries({ queryKey: ["contract-lists"] }),
        queryClient.invalidateQueries({ queryKey: ["nif-lookup"] }),
        queryClient.invalidateQueries({ queryKey: ["identification"] }),
        queryClient.invalidateQueries({ queryKey: ["dossiers"] }),
        queryClient.invalidateQueries({ queryKey: ["tags"] }),
        queryClient.invalidateQueries({ queryKey: ["pinned-contracts"] }),
        queryClient.invalidateQueries({ queryKey: ["suggestions"] }),
        queryClient.invalidateQueries({ queryKey: ["salary-grid"] }),
        queryClient.invalidateQueries({ queryKey: ["institution-prepositions"] }),
        queryClient.invalidateQueries({ queryKey: ["ministers"] })
      ]);
      const refreshed = await syncSupabaseWorkspace(workspaceId, {
        force, verify: verify || synchronizationNeedsRetry.current
      });
      if (refreshed) {
        void Promise.all([
          queryClient.invalidateQueries({ queryKey: ["contracts"] }),
          queryClient.invalidateQueries({ queryKey: ["contract"] }),
          queryClient.invalidateQueries({ queryKey: ["nif-lookup"] }),
          queryClient.invalidateQueries({ queryKey: ["suggestions"] }),
          queryClient.invalidateQueries({ queryKey: ["task_contract_suggestions"] }),
          queryClient.invalidateQueries({ queryKey: ["dossiers"] }),
          queryClient.invalidateQueries({ queryKey: ["identification"] }),
          queryClient.invalidateQueries({ queryKey: ["tags"] }),
          queryClient.invalidateQueries({ queryKey: ["contract-lists"] })
        ]);
      }
      synchronizationNeedsRetry.current = false;
    } catch (error) {
      synchronizationNeedsRetry.current = true;
      console.error("Synchronisation hors ligne impossible.", error);
    } finally {
      synchronizationRunning.current = false;
      refreshSyncState();
      if (forcedSynchronizationPending.current) {
        forcedSynchronizationPending.current = false;
        void synchronize(true);
      }
    }
  }, [isSupabase, queryClient, refreshSyncState, workspaceId]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void synchronize(false, true);
    };
    const handleOffline = () => refreshSyncState();
    let queuedTimer: number | undefined;
    const handleSyncState = (event: Event) => {
      refreshSyncState();
      // IndexedDB was refreshed by another tab. Its revision may already match
      // the server, so a subsequent sync will not invalidate these queries.
      if ((event as CustomEvent).detail?.external) {
        void Promise.all([
          "contracts", "contract", "contract-lists", "nif-lookup", "identification",
          "dossiers", "tags", "suggestions", "task_contract_suggestions"
        ].map(key => queryClient.invalidateQueries({ queryKey: [key] })));
      }
      if ((event as CustomEvent).detail?.queued && navigator.onLine) {
        window.clearTimeout(queuedTimer);
        queuedTimer = window.setTimeout(() => void synchronize(false), 1000);
      }
    };
    // Local reads no longer poll the server. Check its revision even when the
    // outbox is empty so other devices' changes reach an idle open page.
    const retryTimer = window.setInterval(() => {
      const state = getSupabaseSyncState(workspaceId);
      if (navigator.onLine && !state.isSyncing && document.visibilityState === "visible") {
        void synchronize(false, true);
      }
    }, 30_000);
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void synchronize(false, true);
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("contribution-offline-sync", handleSyncState);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleVisibility);

    refreshSyncState();
    // Let the local page render before checking for changes on other devices.
    const initialSyncTimer = navigator.onLine
      ? window.setTimeout(() => void synchronize(false, true), 750)
      : null;

    return () => {
      window.clearInterval(retryTimer);
      window.clearTimeout(queuedTimer);
      if (initialSyncTimer !== null) window.clearTimeout(initialSyncTimer);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("contribution-offline-sync", handleSyncState);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleVisibility);
    };
  }, [queryClient, refreshSyncState, synchronize]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, String(collapsed));
    } catch {}
  }, [collapsed]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_W_KEY, String(sidebarWidth));
    } catch {}
  }, [sidebarWidth]);

  const scope = navigationScope(workspaceId, user?.id ?? "");
  const route = location.pathname + (location.state?.dossierView ?? "") +
    (location.state?.dossiersPanel ? ":dossiers" : "") +
    (location.pathname.endsWith("/contrats/print") ? location.search : "");
  usePageScroll(mainRef, scope, route);

  const startResizing = useCallback(() => {
    setIsResizing(true);
  }, []);

  useEffect(() => {
    if (!isResizing) return;
    let width: number | null = null;
    let frame: number | null = null;
    const paint = () => {
      frame = null;
      const shell = shellRef.current;
      if (shell && width !== null && !shell.classList.contains("sidebar-collapsed")) {
        shell.style.setProperty("--sidebar-w", `${width}px`);
      }
    };
    const resize = (event: MouseEvent) => {
      if (event.clientX < MIN_W || event.clientX > MAX_W) return;
      width = event.clientX;
      if (frame === null) frame = window.requestAnimationFrame(paint);
    };
    const saveUnfinishedDrag = () => {
      if (width === null) return;
      try { localStorage.setItem(SIDEBAR_W_KEY, String(width)); } catch {}
    };
    const stop = () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      paint();
      if (width !== null) setSidebarWidth(width);
      width = null;
      setIsResizing(false);
    };
    window.addEventListener("mousemove", resize);
    window.addEventListener("mouseup", stop);
    window.addEventListener("pagehide", saveUnfinishedDrag);
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      saveUnfinishedDrag();
      window.removeEventListener("mousemove", resize);
      window.removeEventListener("mouseup", stop);
      window.removeEventListener("pagehide", saveUnfinishedDrag);
    };
  }, [isResizing]);

  const toggle = () => setCollapsed((c) => !c);

  const style = {
    "--sidebar-w": collapsed ? "var(--sidebar-w-collapsed)" : `${sidebarWidth}px`
  } as React.CSSProperties;

  return (
    <div
      ref={shellRef}
      className={`app-shell${isResizing ? " is-resizing" : ""}${collapsed ? " sidebar-collapsed" : ""}${isLocked ? " session-locked" : ""}`}
      style={style}
    >
      <a className="skip-to-content" href="#main-content">Aller au contenu</a>
      <Sidebar 
        collapsed={collapsed} 
        onToggle={toggle} 
        onResizeStart={startResizing}
        isResizing={isResizing}
        isOnline={isOnline}
        syncState={syncState}
        onSync={() => void synchronize(true)}
      />
      <NavigationScope.Provider key={scope} value={scope}>
        <div className="main" ref={mainRef}>
          <main className="app-content" id="main-content" tabIndex={-1}>
            <Outlet />
          </main>
        </div>
        {!isLocked && !location.pathname.endsWith("/contrats/print") && <PendingNifNotifications />}
        {!isLocked ? <GlobalContractSearch /> : null}
      </NavigationScope.Provider>
      {isLocked ? <SessionLockScreen /> : null}
    </div>
  );
}
