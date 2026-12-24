import { useEffect, useState } from "react";
import { registerBackupFlush } from "./flush";
import type { AuthUser } from "../auth/auth";
import { backupError, changedEvent, readSettings, saveBackup, statusEvent, type BackupSettings } from "./manager";

export function useComputerBackup(user: AuthUser, enabled: boolean) {
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    if (!enabled || !user.taskSessionToken || typeof indexedDB === "undefined") return;
    let closed = false;
    let profile: BackupSettings | undefined;
    let writing: Promise<void> | undefined;
    let dirty = false;
    let timer: number | undefined;
    const save = async () => {
      window.clearTimeout(timer);
      timer = undefined;
      if (closed || writing || !dirty || !profile?.directory) return;
      dirty = false;
      writing = saveBackup(user, "auto")
        .catch(error => { if (!closed) setProblem(backupError(error)); })
        .finally(() => {
          writing = undefined;
          if (dirty && !closed) schedule();
        });
      await writing;
    };
    const schedule = () => {
      dirty = true;
      if (!writing && timer === undefined && profile?.directory) {
        // Bound the delay even during continuous edits or a large batch import.
        timer = window.setTimeout(() => void save(), 350);
      }
    };
    const read = async (initial = false) => {
      try {
        const current = await readSettings(user);
        if (closed) return;
        profile = current;
        setProblem(current?.problem);
        if (initial && current?.directory) schedule();
      } catch { if (!closed && profile?.directory) setProblem("Dossier de sauvegarde indisponible."); }
    };
    const changed = () => { void read(); };
    const storage = (event: StorageEvent) => { if (event.key === statusEvent) changed(); };
    const visibility = () => {
      if (document.visibilityState === "hidden") void save();
      else if (profile?.problem) schedule();
    };
    const initial = read(true);
    const unregister = registerBackupFlush(async () => {
      await initial;
      if (writing) await writing;
      await save();
    });
    const changes = [changedEvent, "lot-magnets-downloaded", "drafts-changed", "ministers-changed", "contribution_suggestions_updated"];
    for (const event of changes) window.addEventListener(event, schedule);
    window.addEventListener(statusEvent, changed);
    window.addEventListener("storage", storage);
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      closed = true;
      unregister();
      window.clearTimeout(timer);
      for (const event of changes) window.removeEventListener(event, schedule);
      window.removeEventListener(statusEvent, changed);
      window.removeEventListener("storage", storage);
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [user, enabled]);
  return enabled ? problem : undefined;
}
