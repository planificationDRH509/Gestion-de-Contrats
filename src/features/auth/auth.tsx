import { clearNavigation, navigationScope } from "../../lib/navigationState";
import { finishPendingBackup } from "../computerBackup/flush";
import { withBrowserLock } from "../../lib/browserLock";
import { isServiceRestriction } from "../../data/local/syncFailures";
import React, { createContext, useContext, useEffect, useMemo, useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getDefaultWorkspace, listLocalWorkspaces } from "../../data/local/workspaces";
import { getSupabaseClient } from "../../data/supabase/supabaseClient";
import { checkRestrictedService, isSupabaseRestricted, PROBE_HEADER, resumeAfterLogin } from "../../data/supabase/serviceRestriction";
import {
  hasPermission,
  normalizeAppRole,
  type AppPermission,
  type AppRole
} from "./permissions";
import { clearPrivateTaskOfflineData, preparePrivateTaskSession } from "../tasks/privateTaskOffline";
import {
  clearOfflineUnlockCredential,
  forgetOfflineSession,
  forgetRejectedSession,
  isNetworkAuthenticationError,
  parkOfflineSession,
  resumeOfflineSession,
  saveOfflineUnlockCredential,
  verifyOfflineUnlockCredential
} from "./offlineUnlock";

import { authenticatePassword } from "./passwordAuthentication";
import { ACCOUNT_SUSPENDED_MESSAGE, LOCKOUT_CHANGED_EVENT, clearLockoutSession, readAccountLockout,
  pendingAccountSuspensions, recordPasswordFailure, recordOfflineSuccess, recordOnlineSuccess, recordServerSuspension } from "./accountLockout";

export type AuthUser = {
  id: string;
  username: string;
  name: string;
  // Kept as an internal data partition key for backward compatibility.
  workspaceId: string;
  role: AppRole;
  taskSessionToken?: string;
};

type AuthContextValue = {
  user: AuthUser | null;
  isLocked: boolean;
  manuallyLocked: boolean;
  lock: () => void;
  retryService: () => Promise<void>;
  login: (username: string, password: string) => Promise<boolean>;
  unlock: (password: string) => Promise<{ success: boolean; error?: string }>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ success: boolean; error?: string }>;
  activateTaskSession: (
    password: string
  ) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  can: (permission: AppPermission) => boolean;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const AUTH_KEY = "contribution_auth";
const MANUAL_LOCK_KEY = "contribution_manual_lock";
const LAST_ACTIVITY_KEY = "contribution_last_activity";
export const SESSION_INACTIVITY_MS = 15 * 60 * 1000;

export function hasSessionInactivityExpired(
  lastActivityAt: number,
  now = Date.now()
): boolean {
  return now - lastActivityAt >= SESSION_INACTIVITY_MS;
}

function loadLastActivityAt(): number | null {
  try {
    const value = Number(localStorage.getItem(LAST_ACTIVITY_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function saveLastActivityAt(value: number | null) {
  try {
    if (value === null) {
      localStorage.removeItem(LAST_ACTIVITY_KEY);
    } else {
      localStorage.setItem(LAST_ACTIVITY_KEY, String(value));
    }
  } catch {
    // Ignore storage write errors (private mode/quota).
  }
}

export function loadStoredAuthSession(): AuthUser | null {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthUser>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.id !== "string" ||
      typeof parsed.username !== "string" ||
      typeof parsed.name !== "string" ||
      typeof parsed.workspaceId !== "string"
    ) {
      localStorage.removeItem(AUTH_KEY);
      return null;
    }
    return {
      id: parsed.id,
      username: parsed.username,
      name: parsed.name,
      workspaceId: parsed.workspaceId,
      role: normalizeAppRole(parsed.role, parsed.username),
      taskSessionToken:
        typeof parsed.taskSessionToken === "string"
          ? parsed.taskSessionToken
          : undefined
    };
  } catch {
    localStorage.removeItem(AUTH_KEY);
    return null;
  }
}

function saveSession(user: AuthUser | null) {
  try {
    if (!user) {
      localStorage.removeItem(AUTH_KEY);
      return;
    }
    localStorage.setItem(AUTH_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage write errors (private mode/quota).
  }
}

export function AuthProvider({ children, database, storageReady = true }: {
  children: React.ReactNode;
  database?: Promise<void>;
  storageReady?: boolean;
}) {
  const [user, setUser] = useState<AuthUser | null>(() => loadStoredAuthSession());
  const [isLocked, setIsLocked] = useState(() => {
    const lastActivityAt = loadLastActivityAt();
    const session = loadStoredAuthSession();
    return Boolean(
      session && (localStorage.getItem(MANUAL_LOCK_KEY) === session.id || readAccountLockout(session.id).suspended || !session.taskSessionToken ||
        (lastActivityAt && hasSessionInactivityExpired(lastActivityAt)))
    );
  });
  const queryClient = useQueryClient();
  const unlocking = useRef(false);
  const retryService = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    if (!user) return;
    const onSessionChange = (event: StorageEvent) => {
      if (event.key === MANUAL_LOCK_KEY && event.newValue === user.id) setIsLocked(true);
      if (event.key !== AUTH_KEY && event.key !== null) return;
      const current = loadStoredAuthSession();
      if (!current || current.id !== user.id || current.taskSessionToken !== user.taskSessionToken) {
        setUser(null);
        setIsLocked(false);
        queryClient.clear();
      }
    };
    window.addEventListener("storage", onSessionChange);
    return () => window.removeEventListener("storage", onSessionChange);
  }, [user, queryClient]);

  useEffect(() => {
    if (!storageReady) return;
    const enforceLock = () => {
      if (user?.id && readAccountLockout(user.id).suspended) setIsLocked(true);
    };
    enforceLock();
    window.addEventListener(LOCKOUT_CHANGED_EVENT, enforceLock);
    window.addEventListener("storage", enforceLock);
    return () => {
      window.removeEventListener(LOCKOUT_CHANGED_EVENT, enforceLock);
      window.removeEventListener("storage", enforceLock);
    };
  }, [storageReady, user?.id]);

  useEffect(() => {
    if (!storageReady) return;
    const reportPending = () => {
      if (!navigator.onLine || isSupabaseRestricted()) return;
      const pending = pendingAccountSuspensions()[0];
      if (pending?.token) {
        // The transport flushes every pending report before this idempotent RPC.
        void Promise.resolve(getSupabaseClient().rpc("report_offline_suspension", {
          p_session_token: pending.token
        })).catch(() => undefined);
      }
    };
    reportPending();
    const timer = window.setInterval(reportPending, 30_000);
    window.addEventListener("online", reportPending);
    window.addEventListener(LOCKOUT_CHANGED_EVENT, reportPending);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", reportPending);
      window.removeEventListener(LOCKOUT_CHANGED_EVENT, reportPending);
    };
  }, [storageReady]);

  useEffect(() => {
    if (!storageReady || !user?.id || isLocked) return;

    let lastActivityAt = loadLastActivityAt() ?? Date.now();
    let inactivityTimer = 0;

    const scheduleLock = () => {
      window.clearTimeout(inactivityTimer);
      const remaining = SESSION_INACTIVITY_MS - (Date.now() - lastActivityAt);
      if (remaining <= 0) {
        setIsLocked(true);
        return;
      }
      inactivityTimer = window.setTimeout(() => setIsLocked(true), remaining);
    };

    const recordActivity = () => {
      lastActivityAt = Date.now();
      saveLastActivityAt(lastActivityAt);
      scheduleLock();
    };

    const checkAfterVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      lastActivityAt = loadLastActivityAt() ?? lastActivityAt;
      scheduleLock();
    };

    saveLastActivityAt(lastActivityAt);
    scheduleLock();
    window.addEventListener("pointerdown", recordActivity);
    window.addEventListener("keydown", recordActivity);
    window.addEventListener("touchstart", recordActivity, { passive: true });
    document.addEventListener("visibilitychange", checkAfterVisibilityChange);

    return () => {
      window.clearTimeout(inactivityTimer);
      window.removeEventListener("pointerdown", recordActivity);
      window.removeEventListener("keydown", recordActivity);
      window.removeEventListener("touchstart", recordActivity);
      document.removeEventListener("visibilitychange", checkAfterVisibilityChange);
    };
  }, [storageReady, isLocked, user?.id]);

  useEffect(() => {
    if (!storageReady || !user?.id) return;
    let active = true;
    const refreshRole = async (probe = false) => {
      if (!active) return false;
      const supabase = getSupabaseClient();
      const query = supabase
        .from("app_users")
        .select("role, is_suspended")
        .eq("id", user.id);
      if (probe) query.setHeader(PROBE_HEADER, "1");
      const { data, error } = await query.maybeSingle();
      if (!active || error || loadStoredAuthSession()?.taskSessionToken !== user.taskSessionToken) return false;
      if (!data || data.is_suspended) {
        forgetOfflineSession();
        localStorage.removeItem(MANUAL_LOCK_KEY);
        clearOfflineUnlockCredential(user.id);
        saveSession(null);
        saveLastActivityAt(null);
        setUser(null);
        queryClient.clear();
        setIsLocked(false);
        return false;
      }
      if (probe && typeof data.role !== "string") return false;
      const role = normalizeAppRole(data.role, user.username);
      if (role === user.role) return true;
      setUser((current) => {
        if (!current || current.id !== user.id) return current;
        const next = { ...current, role };
        saveSession(next);
        return next;
      });
      return true;
    };
    const recover = () => refreshRole(true);
    retryService.current = () => checkRestrictedService(recover, true);
    const checkAccount = () => {
      const check = isSupabaseRestricted() ? checkRestrictedService(recover) : refreshRole();
      void check.catch(() => undefined);
    };
    checkAccount();
    const timer = window.setInterval(checkAccount, 30_000);
    window.addEventListener("focus", checkAccount);
    window.addEventListener("online", checkAccount);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", checkAccount);
      window.removeEventListener("online", checkAccount);
    };
  }, [storageReady, queryClient, user?.id, user?.role, user?.username]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLocked,
      manuallyLocked: Boolean(isLocked && user && localStorage.getItem(MANUAL_LOCK_KEY) === user.id),
      lock: () => {
        if (!user) return;
        setIsLocked(true);
        localStorage.setItem(MANUAL_LOCK_KEY, user.id);
      },
      retryService: () => retryService.current(),
      login: (username: string, password: string) => withBrowserLock("account-session", async () => {
        if (database) await database;
        const signInLocally = async () => {
          if (loadStoredAuthSession()) return false;
          const previous = await resumeOfflineSession(username, password);
          if (!previous) return false;
          localStorage.setItem(AUTH_KEY, JSON.stringify(previous));
          forgetOfflineSession();
          localStorage.removeItem(MANUAL_LOCK_KEY);
          saveLastActivityAt(Date.now());
          setUser(previous);
          setIsLocked(false);
          return true;
        };
        if (!navigator.onLine) return signInLocally();
        const supabase = getSupabaseClient();
        const result = await supabase.rpc("login_app_user", {
          p_username: username,
          p_password: password
        });
        const data = result.data as {
          id: string; username: string; full_name: string; role: string;
          workspaces: string[]; taskSessionToken: string; error?: string;
        } | null;

        const refusal = data?.error ?? result.error?.message ?? "";
        if (/APP_ACCOUNT_SUSPENDED|TASK_SESSION_INVALID_CREDENTIALS/.test(refusal) ||
            result.status === 401 || result.status === 403) {
          await forgetRejectedSession(username);
          if (/APP_ACCOUNT_SUSPENDED/.test(refusal)) throw new Error(ACCOUNT_SUSPENDED_MESSAGE);
          return false;
        }
        // Only a quota block or a missing network response permits local sign-in.
        if (result.status === 402 || result.status === 0 && result.error &&
            (isServiceRestriction(result.error) || isNetworkAuthenticationError(result.error) && !/HTTP \d+/.test(refusal))) {
          return signInLocally();
        }
        if (result.error || data?.error || !data || typeof data.taskSessionToken !== "string") {
          if (!result.error) await forgetRejectedSession(username);
          return false;
        }

        // Existing accounts keep their historical data partition, while the
        // workspace concept is no longer exposed in the product.
        const legacyWorkspaceIds = data.workspaces || [];
        const dataPartition =
          listLocalWorkspaces().find((item) => legacyWorkspaceIds.includes(item.id)) ||
          getDefaultWorkspace();

        const sessionUser: AuthUser = {
          id: data.id,
          username: data.username,
          name: data.full_name,
          workspaceId: dataPartition.id,
          role: normalizeAppRole((data as { role?: unknown }).role, data.username),
          taskSessionToken: data.taskSessionToken
        };
        if (!recordOnlineSuccess(sessionUser.id, data.taskSessionToken)) throw new Error(ACCOUNT_SUSPENDED_MESSAGE);
        const previous = loadStoredAuthSession();
        if (previous?.id === sessionUser.id && previous.taskSessionToken) await preparePrivateTaskSession(previous.id, previous.taskSessionToken);
        forgetOfflineSession();
        localStorage.removeItem(MANUAL_LOCK_KEY);
        setUser(sessionUser);
        saveSession(sessionUser);
        resumeAfterLogin();
        await saveOfflineUnlockCredential(sessionUser.id, password);
        saveLastActivityAt(Date.now());
        setIsLocked(false);
        return true;
      }),
      unlock: async (password: string) => {
        if (unlocking.current) return { success: false, error: "Vérification en cours." };
        unlocking.current = true;
        try {
          if (!user?.id) {
            return {
              success: false,
              error: "Votre session a expiré. Veuillez vous reconnecter."
            };
          }

          if (readAccountLockout(user.id).suspended) return { success: false, error: ACCOUNT_SUSPENDED_MESSAGE };
          // An inactivity lock protects an existing session. Verify its local
          // credential first, without waiting for Internet or rotating the token.
          const localMatches = user.taskSessionToken
            ? await verifyOfflineUnlockCredential(user.id, password)
            : null;

          const unlockLocally = async () => {
            if (loadStoredAuthSession()?.taskSessionToken !== user.taskSessionToken) return { success: false, error: "Votre session a expiré." };
            if (readAccountLockout(user.id).suspended) return { success: false, error: ACCOUNT_SUSPENDED_MESSAGE };
            if (!user.taskSessionToken) return { success: false, error: "Une connexion Internet est requise." };
            if (localMatches === null) {
              return {
                success: false as const,
                error: "Une connexion Internet est requise pour activer le déverrouillage hors ligne."
              };
            }
            if (!localMatches) {
              const state = recordPasswordFailure(user.id, user.taskSessionToken);
              return { success: false as const, error: state.suspended ? ACCOUNT_SUSPENDED_MESSAGE : "Mot de passe incorrect." };
            }
            if (!recordOfflineSuccess(user.id)) return { success: false, error: ACCOUNT_SUSPENDED_MESSAGE };
            localStorage.removeItem(MANUAL_LOCK_KEY);
            saveLastActivityAt(Date.now());
            setIsLocked(false);
            return { success: true as const };
          };

          if (localMatches !== null || (typeof navigator !== "undefined" && !navigator.onLine)) {
            return await unlockLocally();
          }

          let taskSessionToken: string | undefined;
          try {
            const taskSession = await authenticatePassword(user.id, password);
            if (!taskSession.error && typeof taskSession.data === "string") {
              taskSessionToken = taskSession.data;
            } else if (isNetworkAuthenticationError(taskSession.error)) {
              return await unlockLocally();
            } else if (/APP_ACCOUNT_SUSPENDED/i.test(taskSession.error?.message ?? "")) {
              recordServerSuspension(user.id);
              return { success: false, error: ACCOUNT_SUSPENDED_MESSAGE };
            } else if (/TASK_SESSION_INVALID_CREDENTIALS/i.test(taskSession.error?.message ?? "")) {
              const state = recordPasswordFailure(user.id, user.taskSessionToken, taskSession.failedAttempts);
              return { success: false, error: state.suspended ? ACCOUNT_SUSPENDED_MESSAGE : "Mot de passe incorrect." };
            }
          } catch (error) {
            if (isNetworkAuthenticationError(error)) return await unlockLocally();
          }

          // Online authentication must fail closed if the server cannot verify it.
          if (!taskSessionToken) {
            return { success: false, error: "Impossible de vérifier le mot de passe." };
          }

          if (!recordOnlineSuccess(user.id, taskSessionToken)) return { success: false, error: ACCOUNT_SUSPENDED_MESSAGE };
          if (taskSessionToken && user.taskSessionToken) {
            try {
              await preparePrivateTaskSession(user.id, user.taskSessionToken);
            } catch (error) {
              console.warn("Private task cache could not be prepared:", error);
              return { success: false, error: "Impossible de déverrouiller les données locales." };
            }
          }
          const nextUser = taskSessionToken
            ? { ...user, taskSessionToken }
            : user;
          setUser(nextUser);
          saveSession(nextUser);
          await saveOfflineUnlockCredential(user.id, password);
          localStorage.removeItem(MANUAL_LOCK_KEY);
          saveLastActivityAt(Date.now());
          setIsLocked(false);
          return { success: true };
        } finally { unlocking.current = false; }
      },
      changePassword: async (currentPassword: string, newPassword: string) => {
        if (!user?.id) {
          return {
            success: false,
            error: "Votre session a expiré. Veuillez vous reconnecter."
          };
        }

        const supabase = getSupabaseClient();
        const verificationSession = await authenticatePassword(user.id, currentPassword);
        if (
          verificationSession.error ||
          typeof verificationSession.data !== "string"
        ) {
          const message = verificationSession.error?.message ?? "";
          if (/APP_ACCOUNT_SUSPENDED/.test(message)) {
            recordServerSuspension(user.id);
            return { success: false, error: ACCOUNT_SUSPENDED_MESSAGE };
          }
          if (/TASK_SESSION_INVALID_CREDENTIALS/i.test(message)) {
            return { success: false, error: "Le mot de passe actuel est incorrect." };
          }
          return {
            success: false,
            error: message || "Impossible de vérifier le mot de passe actuel."
          };
        }

        if (user.taskSessionToken) await preparePrivateTaskSession(user.id, user.taskSessionToken);
        const result = await supabase.rpc("change_app_user_password", {
          p_session_token: verificationSession.data,
          p_current_password: currentPassword,
          p_new_password: newPassword
        });

        if (result.error || result.data !== true) {
          await supabase.rpc("revoke_task_session", {
            p_session_token: verificationSession.data
          });
          const message = result.error?.message ?? "";
          if (/APP_PASSWORD_CURRENT_INVALID/i.test(message)) {
            return { success: false, error: "Le mot de passe actuel est incorrect." };
          }
          if (/APP_PASSWORD_TOO_SHORT/i.test(message)) {
            return {
              success: false,
              error: "Le nouveau mot de passe doit contenir au moins 8 caractères."
            };
          }
          if (/APP_PASSWORD_UNCHANGED/i.test(message)) {
            return {
              success: false,
              error: "Le nouveau mot de passe doit être différent du mot de passe actuel."
            };
          }
          if (/Could not find the function|PGRST202|change_app_user_password/i.test(message)) {
            return {
              success: false,
              error: "La modification du mot de passe n’est pas encore activée sur le serveur."
            };
          }
          return {
            success: false,
            error: message || "Impossible de modifier le mot de passe."
          };
        }

        const taskSession = await authenticatePassword(user.id, newPassword);
        const nextUser = {
          ...user,
          taskSessionToken:
            !taskSession.error && typeof taskSession.data === "string"
              ? taskSession.data
              : undefined
        };
        setUser(nextUser);
        saveSession(nextUser);
        await saveOfflineUnlockCredential(user.id, newPassword);
        await queryClient.invalidateQueries({ queryKey: ["private_tasks", user.id] });
        await queryClient.invalidateQueries({ queryKey: ["task_recipients", user.id] });
        return { success: true };
      },
      activateTaskSession: async (password: string) => {
        if (!user?.id) {
          return {
            success: false,
            error: "Votre session principale a expiré. Veuillez vous reconnecter."
          };
        }

        const taskSession = await authenticatePassword(user.id, password);

        if (taskSession.error || typeof taskSession.data !== "string") {
          const message = taskSession.error?.message ?? "";
          if (/APP_ACCOUNT_SUSPENDED/.test(message)) {
            recordServerSuspension(user.id);
            return { success: false, error: ACCOUNT_SUSPENDED_MESSAGE };
          }
          if (/TASK_SESSION_INVALID_CREDENTIALS/i.test(message)) {
            return {
              success: false,
              error: "Mot de passe incorrect."
            };
          }
          if (/Could not find the function|PGRST202|create_task_session/i.test(message)) {
            return {
              success: false,
              error: "La liste privée n’est pas encore activée sur le serveur."
            };
          }
          return {
            success: false,
            error: message || "Impossible d’activer la liste privée."
          };
        }

        if (user.taskSessionToken) await preparePrivateTaskSession(user.id, user.taskSessionToken);
        const nextUser = {
          ...user,
          taskSessionToken: taskSession.data
        };
        setUser(nextUser);
        saveSession(nextUser);
        await queryClient.invalidateQueries({ queryKey: ["private_tasks", user.id] });
        await queryClient.invalidateQueries({ queryKey: ["task_recipients", user.id] });
        return { success: true };
      },
      logout: () => withBrowserLock("account-session", async () => {
        await finishPendingBackup();
        const current = loadStoredAuthSession();
        if (!user || current?.id !== user.id || current.taskSessionToken !== user.taskSessionToken) return;
        forgetOfflineSession();
        const offline = !navigator.onLine || isSupabaseRestricted();
        let parked = false;
        if (offline) {
          // Finish the local save before showing the login form. The user
          // may close the tab immediately after signing out.
          try { parked = await parkOfflineSession(user); }
          catch (error) { console.warn("Offline sign-in could not be prepared:", error); }
        }
        localStorage.removeItem(MANUAL_LOCK_KEY);
        setUser(null);
        saveSession(null);
        saveLastActivityAt(null);
        setIsLocked(false);
        queryClient.removeQueries({ queryKey: ["private_tasks"] });
        queryClient.removeQueries({ queryKey: ["task_recipients"] });
        clearNavigation(navigationScope(user.workspaceId, user.id));
        try {
          if (!offline && user.taskSessionToken) {
            const result = await getSupabaseClient().rpc("revoke_task_session", {
              p_session_token: user.taskSessionToken
            });
            // A quota reply can first arrive on sign-out. Never restore a
            // revoked session or assume a timed-out revocation did not commit.
            if (result?.status === 402 || result?.status === 0 && isServiceRestriction(result.error)) {
              parked = await parkOfflineSession(user);
            }
          }
        } catch (error) {
          console.warn("Offline sign-in could not be prepared:", error);
        } finally {
          clearOfflineUnlockCredential(user.id);
          clearLockoutSession(user.id);
        }
        if (!parked && user.taskSessionToken) {
          try {
            await clearPrivateTaskOfflineData(user.id, user.taskSessionToken);
          } catch (error) {
            // An unreadable task cache must not prevent switching accounts.
            console.warn("Private task cache could not be cleared:", error);
          }
        }
      }),
      can: (permission: AppPermission) =>
        Boolean(user && hasPermission(user.role, permission))
    }),
    [database, isLocked, queryClient, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth doit être utilisé dans AuthProvider");
  }
  return ctx;
}
