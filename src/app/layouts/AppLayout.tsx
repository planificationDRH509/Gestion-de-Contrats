import { selectDb } from "../../data/local/localDb";
import { SYNC_INTERVAL_MS } from "../../lib/syncInterval";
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

const workspaceQueries = [
  "contracts", "contract", "contract-lists", "nif-lookup", "identification", "dossiers",
  "tags", "suggestions", "task_contract_suggestions"
];
const referenceQueries = { salary: "salary-grid", prepositions: "institution-prepositions", ministers: "ministers" };
function pendingReferences(workspaceId: string) {
  return selectDb(db => {
    const keys = new Set<string>();
    for (const item of db.outbox) {
      if (item.syncedAt || item.workspaceId !== workspaceId) continue;
      if (item.type === "pin.set") keys.add("pinned-contracts");
      const scope = item.payload.scope;
      if (item.type === "reference.change" && (scope === "salary" || scope === "prepositions" || scope === "ministers")) {
        keys.add(referenceQueries[scope]);
      }
    }
    return [...keys];
  });
}
const manualQueries = [...Object.values(referenceQueries), "pinned-contracts", "contract-drafts", "contract-roadmaps", "dossier-roadmaps", "person-attachments"];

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
  const nextCheck = useRef({ workspaceId: "", at: 0, retryDelay: 0 });

  const overview = useSyncOverview(syncState);

  const refreshSyncState = useCallback(() => {
    setIsOnline(navigator.onLine);
    setSyncState(getSupabaseSyncState(workspaceId));
  }, [workspaceId]);

  const invalidate = useCallback((keys: string[]) => Promise.all(
    keys.map(key => queryClient.invalidateQueries({ queryKey: [key] }, { cancelRefetch: false }))
  ), [queryClient]);

  const synchronize = useCallback(async (mode: "upload" | "check" | "manual") => {
    if (!isSupabase || !workspaceId || !navigator.onLine || isLocked) return;
    const force = mode === "manual";
    if (synchronizationRunning.current) {
      if (force) forcedSynchronizationPending.current = true;
      return;
    }
    synchronizationRunning.current = true;
    try {
      const current = getSupabaseSyncState(workspaceId);
      const hasChanges = current.pendingCount > 0;
      const affected = hasChanges && !force ? pendingReferences(workspaceId) : [];
      if (hasChanges || force || !current.incremental) await syncSupabaseOutbox();
      // A local save must reach the server promptly, without downloading the
      // workspace again or postponing the next scheduled read.
      if (hasChanges) void invalidate([...workspaceQueries, ...affected]);
      if (mode === "upload") return;

      const refreshed = await syncSupabaseWorkspace(workspaceId, { force, verify: !force });
      nextCheck.current = { workspaceId, at: Date.now() + SYNC_INTERVAL_MS, retryDelay: 0 };
      if (refreshed || force) await invalidate(workspaceQueries);
      if (force) await invalidate(manualQueries);
    } catch (error) {
      if (mode !== "upload") {
        // A failed download may already have transferred part of a large snapshot.
        const previous = nextCheck.current.workspaceId === workspaceId ? nextCheck.current.retryDelay : 0;
        const retryDelay = Math.min(SYNC_INTERVAL_MS, previous ? previous * 2 : 30_000);
        nextCheck.current = { workspaceId, at: Date.now() + retryDelay, retryDelay };
      }
      console.error("Synchronisation hors ligne impossible.", error);
      if (force) throw error;
    } finally {
      synchronizationRunning.current = false;
      refreshSyncState();
      if (forcedSynchronizationPending.current) {
        forcedSynchronizationPending.current = false;
        await synchronize("manual");
      }
    }
  }, [isSupabase, isLocked, workspaceId, refreshSyncState, invalidate]);

  useEffect(() => {
    let checkTimer: number | undefined;
    let queuedTimer: number | undefined;
    let disposed = false;
    const active = () => isSupabase && !isLocked && !!workspaceId && navigator.onLine;
    const schedule = () => {
      if (disposed || !active() || document.visibilityState !== "visible") return;
      const current = getSupabaseSyncState(workspaceId);
      const remaining = deadline(current.lastCheckedAt) - Date.now();
      // Pending writes keep their own retry schedule even when downloads back off.
      const delay = current.pendingCount ? Math.min(30_000, remaining) : remaining;
      window.clearTimeout(checkTimer);
      checkTimer = window.setTimeout(() => void checkWhenDue(), Math.max(1000, delay));
    };
    const deadline = (checkedAt?: string) => {
      const last = Date.parse(checkedAt ?? "");
      if (nextCheck.current.workspaceId === workspaceId && nextCheck.current.retryDelay) return nextCheck.current.at;
      return Math.max(
        nextCheck.current.workspaceId === workspaceId ? nextCheck.current.at : 0,
        last <= Date.now() ? last + SYNC_INTERVAL_MS : 0
      );
    };
    const checkWhenDue = async (reconnected = false) => {
      window.clearTimeout(checkTimer);
      if (!active() || document.visibilityState !== "visible") return;
      const current = getSupabaseSyncState(workspaceId);
      if (reconnected || deadline(current.lastCheckedAt) <= Date.now()) {
        await synchronize("check");
      } else if (current.pendingCount) {
        await synchronize("upload");
      }
      schedule();
    };
    const handleOnline = () => {
      setIsOnline(true);
      if (document.visibilityState === "visible") void checkWhenDue(true);
      else if (active() && getSupabaseSyncState(workspaceId).pendingCount) void synchronize("upload");
    };
    const handleSyncState = (event: Event) => {
      refreshSyncState();
      const detail = (event as CustomEvent).detail;
      if (detail?.external) void invalidate(workspaceQueries);
      if (detail?.queued && active()) {
        window.clearTimeout(queuedTimer);
        queuedTimer = window.setTimeout(() => void synchronize("upload").then(schedule), 1000);
      }
    };
    const handleVisibility = () => { void checkWhenDue(); };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", refreshSyncState);
    window.addEventListener("contribution-offline-sync", handleSyncState);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleVisibility);
    refreshSyncState();
    if (active()) checkTimer = window.setTimeout(() => void checkWhenDue(), 750);
    return () => {
      disposed = true;
      window.clearTimeout(checkTimer);
      window.clearTimeout(queuedTimer);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", refreshSyncState);
      window.removeEventListener("contribution-offline-sync", handleSyncState);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleVisibility);
    };
  }, [isSupabase, isLocked, refreshSyncState, synchronize, workspaceId, invalidate]);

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
        onSync={async () => { await Promise.all([synchronize("manual"), syncMagnets(), overview.refresh()]); }}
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
