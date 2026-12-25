import { useState, useEffect } from "react";
import { NavLink } from "react-router-dom";
import { useAuth, AuthUser } from "../../features/auth/auth";
import { syncSuggestionsFromServer } from "../../data/local/suggestionsDb";
import type { SupabaseSyncState } from "../../data/supabase/supabaseProvider";
import { APP_ROLE_LABELS } from "../../features/auth/permissions";
import { SyncIssuesModal } from "../../features/sync/SyncIssuesModal";
import { useComputerBackup } from "../../features/computerBackup/useComputerBackup";
import { MobileNavigation } from "./MobileNavigation";
import { NavigationIcon, type NavigationSymbol } from "../ui/AnimatedIcons";

interface SidebarProps {
  mobile?: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onResizeStart?: () => void;
  isResizing?: boolean;
  isOnline?: boolean;
  syncState: SupabaseSyncState;
  onSync: () => void;
}

export function Sidebar({ mobile, collapsed, onToggle, onResizeStart, isResizing, isOnline = true, syncState, onSync }: SidebarProps) {
  const { user, logout, can, isLocked } = useAuth();
  const mode = (import.meta.env.VITE_DATA_PROVIDER ?? "local").toLowerCase();

  useEffect(() => {
    if (user?.workspaceId && mode === "local") {
      syncSuggestionsFromServer(user.workspaceId);
    }
  }, [mode, user?.workspaceId]);

  if (!user) return null;
  if (mobile) return isLocked ? null : <MobileNavigation user={user} onLogout={logout} isOnline={isOnline} />;

  return (
    <aside className={`sidebar${collapsed ? " collapsed" : ""}${isResizing ? " is-resizing" : ""}`}>
      <div className="sidebar-header">
        <div className="sidebar-top">
          <button
            className="sidebar-toggle-hamburger"
            onClick={onToggle}
            title={collapsed ? "Afficher le menu" : "Réduire le menu"}
            type="button"
          >
            <span className="material-symbols-rounded">
              {collapsed ? "keyboard_double_arrow_right" : "keyboard_double_arrow_left"}
            </span>
          </button>
          
          {!collapsed && (
            <div className="app-mark">
              <span className="app-mark-icon material-symbols-rounded">diversity_3</span>
              <span className="app-mark-copy">
                <strong>Ressources</strong>
                <small>Humaines</small>
              </span>
            </div>
          )}
        </div>
      </div>

      <nav className="sidebar-nav">
        <NavItem 
          to="/app/contrats" 
          icon="description" 
          label="Contrats" 
          collapsed={collapsed} 
          end 
        />
        <NavItem to="/app/dossiers" icon="folder" label="Dossiers" collapsed={collapsed} />
        <NavItem to="/app/listes" icon="inventory_2" label="Lots" collapsed={collapsed} />
        {can("contracts.create") ? (
          <NavItem
            to="/app/contrats/nouveau"
            icon="add_circle"
            label="Nouveau contrat"
            shortLabel="Nouveau"
            collapsed={collapsed}
          />
        ) : null}
        <NavItem
          to="/app/taches"
          icon="checklist"
          label="Mes tâches"
          shortLabel="Tâches"
          collapsed={collapsed}
        />
        <NavItem 
          to="/app/statistiques" 
          icon="analytics" 
          label="Statistiques" 
          shortLabel="Stats"
          collapsed={collapsed} 
        />
        {can("identification.manage") ? (
          <NavItem
            to="/app/identification"
            icon="badge"
            label="Identification"
            shortLabel="Identité"
            collapsed={collapsed}
          />
        ) : null}

        <div className="nav-divider" />
        
        <NavItem
          to="/app/parametres"
          icon="settings"
          label="Paramètres"
          shortLabel="Réglages"
          collapsed={collapsed}
        />
      </nav>

      <SidebarFooter 
        user={user} 
        collapsed={collapsed} 
        mode={mode} 
        isOnline={isOnline}
        isLocked={isLocked}
        syncState={syncState}
        onSync={onSync}
        onLogout={logout} 
      />

      <div 
        className="sidebar-resizer" 
        onMouseDown={onResizeStart}
      />
    </aside>
  );
}

function NavItem({ to, icon, label, shortLabel, collapsed, end }: { to: string, icon: NavigationSymbol, label: string, shortLabel?: string, collapsed: boolean, end?: boolean }) {
  return (
    <NavLink
      to={to}
      state={to === "/app/contrats" ? { fromContractsSidebar: true } : undefined}
      end={end}
      aria-label={label}
      className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
      data-tooltip={collapsed ? label : undefined}
      data-tooltip-placement="right"
      data-tooltip-desktop="true"
    >
      <NavigationIcon name={icon} />
      <span className="sidebar-label sidebar-label-full">{label}</span>
      <span className="sidebar-label sidebar-label-short">{shortLabel ?? label}</span>
    </NavLink>
  );
}

function SidebarFooter({ user, collapsed, mode, isOnline, isLocked, syncState, onSync, onLogout }: { user: AuthUser, collapsed: boolean, mode: string, isOnline: boolean, isLocked: boolean, syncState: SupabaseSyncState, onSync: () => void, onLogout: () => void }) {
  const { lock } = useAuth();
  const backupProblem = useComputerBackup(user, mode === "supabase" && !isLocked);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showSyncing, setShowSyncing] = useState(false);
  const [issuesOpen, setIssuesOpen] = useState(false);

  useEffect(() => setIssuesOpen(false), [user.id, user.workspaceId, isLocked]);

  useEffect(() => {
    if (!syncState.isSyncing) {
      setShowSyncing(false);
      return;
    }
    const timer = window.setTimeout(() => setShowSyncing(true), 500);
    return () => window.clearTimeout(timer);
  }, [syncState.isSyncing]);

  const synchronized = isOnline && !isLocked && !syncState.checkingPending && !showSyncing &&
    !syncState.pendingCount && !syncState.lastError && Boolean(syncState.lastFullSyncedAt);

  return (
    <div className="sidebar-footer">
      {!isOnline && !collapsed && (
        <div className="offline-notice">
          <span className="material-symbols-rounded">cloud_off</span>
          <span>
            Hors ligne · {syncState.cached.contracts} contrats et {syncState.cached.applicants} fiches disponibles
            {syncState.pendingCount > 0 ? ` · ${syncState.pendingCount} modification${syncState.pendingCount > 1 ? "s" : ""} en attente` : ""}
          </span>
        </div>
      )}

      {mode === "supabase" && (
        <button
          type="button"
          className="offline-sync-card"
          onClick={() => setIssuesOpen(true)}
          disabled={isLocked}
          title="Synchronisation"
          aria-label="Afficher la synchronisation"
          aria-haspopup="dialog"
          aria-expanded={issuesOpen && !isLocked}
        >
          <span aria-hidden="true" className={`material-symbols-rounded${isOnline && showSyncing ? " is-spinning" : ""}`}>
            {!isOnline ? "cloud_off" : showSyncing ? "sync" : syncState.lastError ? "sync_problem" : syncState.pendingCount > 0 ? "cloud_upload" : "offline_pin"}
          </span>
          {!collapsed && <span className="offline-sync-copy">
            {backupProblem && <small className="backup-problem">Sauvegarde interrompue</small>}
            <strong>
              {!isOnline
                ? "Hors ligne"
                : showSyncing
                ? "Synchronisation…"
                : syncState.lastError
                  ? "Synchronisation à vérifier"
                  : syncState.pendingCount > 0
                  ? `${syncState.pendingCount} modification${syncState.pendingCount > 1 ? "s" : ""} en attente`
                  : syncState.lastFullSyncedAt ? "Disponible hors ligne" : "Télécharger hors ligne"}
            </strong>
            {syncState.lastSyncedAt && <small>
              {`Mis à jour ${new Date(syncState.lastSyncedAt).toLocaleString("fr-HT", { dateStyle: "short", timeStyle: "short" })}`}
            </small>}
          </span>}
        </button>
      )}

      {issuesOpen && !isLocked && <SyncIssuesModal key={`${user.id}:${user.workspaceId}`} workspaceId={user.workspaceId}
        isOnline={isOnline} isSyncing={syncState.isSyncing} pendingCount={syncState.pendingCount}
        additionalErrors={syncState.additionalErrors} onSync={onSync} onClose={() => setIssuesOpen(false)} />}
      
      {!collapsed ? (
        <div className="user-menu-shell">
          <button 
            className="user-card-btn"
            onClick={() => setMenuOpen(!menuOpen)}
            type="button"
            aria-expanded={menuOpen}
          >
            <div className={`user-card${menuOpen ? " is-open" : ""}`}>
              <span className="user-avatar" aria-hidden="true">
                {user.name.trim().charAt(0).toUpperCase() || "U"}
              </span>
              <div className="user-copy">
                <div className="user-name">{user.name}</div>
                <div className="user-meta">
                  @{user.username} · {APP_ROLE_LABELS[user.role]}
                </div>
              </div>
              <span className="material-symbols-rounded user-chevron">
                {menuOpen ? 'expand_less' : 'expand_more'}
              </span>
            </div>
          </button>

          {menuOpen && (
            <div className="user-dropdown-menu">
              <button className="dropdown-item" type="button" onClick={() => { setMenuOpen(false); onLogout(); }}>
                <span className="material-symbols-rounded">sync_alt</span>
                Changer d'utilisateur
              </button>
              <button className="dropdown-item" type="button" onClick={() => { setMenuOpen(false); lock(); }}>
                <span className="material-symbols-rounded">lock</span>
                Verrouiller la session
              </button>
              <div className="dropdown-divider" />
              <button className="dropdown-item danger" type="button" onClick={onLogout}>
                <span className="material-symbols-rounded">logout</span>
                Se déconnecter
              </button>
            </div>
          )}
          
          {mode === "supabase" ? (
            <button type="button" className="sidebar-mode" disabled={isLocked}
              aria-haspopup="dialog" aria-expanded={issuesOpen && !isLocked} onClick={() => setIssuesOpen(true)}>
              <span className={`sidebar-mode-dot${synchronized ? " is-online" : ""}`} />
              {synchronized ? "Données synchronisées" : "Données locales"}
            </button>
          ) : (
            <div className="sidebar-mode">
              <span className={`sidebar-mode-dot${isOnline ? " is-online" : ""}`} />
              Données locales
            </div>
          )}
        </div>
      ) : (
        <button
          className="icon-btn"
          onClick={onLogout}
          type="button"
          title="Se déconnecter"
          style={{ width: '100%' }}
        >
          <span className="material-symbols-rounded icon">logout</span>
        </button>
      )}
    </div>
  );
}
