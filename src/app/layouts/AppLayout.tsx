import { NavigationScope, navigationScope, usePageScroll } from "../../lib/navigationState";
import { useSyncOverview } from "../../features/sync/useSyncOverview";
import { useDrafts } from "../../features/settings/draftsApi";
import { useState, useEffect, useCallback, useRef } from "react";
import { useMinisters } from "../../features/settings/ministersApi";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Sidebar } from "./Sidebar";
import { isMobileSection } from "./MobileNavigation";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";
import {
  getSupabaseSyncState,
  syncSupabaseOutbox,
  syncSupabaseWorkspace
} from "../../data/supabase/supabaseProvider";
import { useAuth } from "../../features/auth/auth";
import { PendingNifNotifications } from "../../features/lists/PendingListNifs";
import { useLotMagnetSync } from "../../features/lists/lotMagnetSync";
import { PrintStatusProvider } from "../../features/contracts/PrintStatusProvider";
import { GlobalContractSearch } from "../components/GlobalContractSearch";
import { SessionLockScreen } from "../../features/auth/SessionLockScreen";

const SIDEBAR_KEY = "sidebar-collapsed";
const SIDEBAR_W_KEY = "sidebar-width";
const DEFAULT_W = 280;
const MIN_W = 200;
const MAX_W = 480;

export function AppLayout() {
  useMinisters();
  useDrafts();
  const { user, isLocked } = useAuth();
  const location = useLocation();
  const mobile = useIsMobileViewport();
  const queryClient = useQueryClient();
  const mainRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const workspaceId = user?.workspaceId ?? "";
  const isSupabase = (import.meta.env.VITE_DATA_PROVIDER ?? "local") === "supabase";
  const syncMagnets = useLotMagnetSync(workspaceId,
    isLocked || (isSupabase && !user?.taskSessionToken) ? "" : user?.id ?? "", location.pathname === "/app/listes");
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === "true";
    } catch {
      return false;
    }
  });

  const [inContractSheet, setInContractSheet] = useState(false);
  const setContractSheetMode = useCallback((active: boolean) => {
    setInContractSheet(active);
    setCollapsed(active);
  }, []);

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

  const overview = useSyncOverview(syncState);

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
      const current = getSupabaseSyncState(workspaceId);
      const hadPendingChanges = current.pendingCount > 0;
      // Avoid decrypting the entire database just to poll an empty queue.
      if (force || hadPendingChanges || !current.incremental) await syncSupabaseOutbox();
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
      if (!isSupabase || !navigator.onLine || document.visibilityState !== "visible" || synchronizationRunning.current) return;
      if (!getSupabaseSyncState(workspaceId).isSyncing) void synchronize(false, true);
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
  }, [isSupabase, queryClient, refreshSyncState, synchronize, workspaceId]);

  useEffect(() => {
    if (inContractSheet) return;
    try {
      localStorage.setItem(SIDEBAR_KEY, String(collapsed));
    } catch {}
  }, [collapsed, inContractSheet]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_W_KEY, String(sidebarWidth));
    } catch {}
  }, [sidebarWidth]);

  const scope = navigationScope(workspaceId, user?.id ?? "");
  const route = location.pathname + (location.state?.dossierView ?? "") +
    (location.state?.lotView ? ":lot:" + location.state.lotView.id : "") +
    (location.pathname.endsWith("/contrats/print") || location.pathname.endsWith("/dossiers") ? location.search : "");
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
      className={`app-shell${mobile ? " mobile-reader" : ""}${isResizing ? " is-resizing" : ""}${collapsed ? " sidebar-collapsed" : ""}${isLocked ? " session-locked" : ""}`}
      style={style}
    >
      <a className="skip-to-content" href="#main-content">Aller au contenu</a>
      <Sidebar 
        mobile={mobile}
        collapsed={collapsed} 
        onToggle={toggle} 
        onResizeStart={startResizing}
        isResizing={isResizing}
        isOnline={isOnline}
        syncState={overview.state}
        onSync={async () => { await Promise.all([synchronize(true), syncMagnets(), overview.refresh()]); }}
      />
      <NavigationScope.Provider key={scope} value={scope}>
        <div className="main" ref={mainRef}>
          <main className="app-content" id="main-content" tabIndex={-1}>
            <PrintStatusProvider>
              {mobile && !isMobileSection(location.pathname)
                ? <Navigate to="/app/contrats" replace />
                : <Outlet context={setContractSheetMode} />}
            </PrintStatusProvider>
          </main>
        </div>
        {!mobile && !isLocked && !location.pathname.endsWith("/contrats/print") && <PendingNifNotifications />}
        {!mobile && !isLocked ? <GlobalContractSearch /> : null}
      </NavigationScope.Provider>
      {isLocked ? <SessionLockScreen /> : null}
    </div>
  );
}
