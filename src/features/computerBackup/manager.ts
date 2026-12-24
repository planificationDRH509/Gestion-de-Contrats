import { get, set } from "idb-keyval";
import { openLocalValue, sealLocalValue, type SealedValue } from "../../data/local/deviceVault";
import { withBrowserLock } from "../../lib/browserLock";
import type { AuthUser } from "../auth/auth";
import { backupLock, captureData, owner, requireOwner } from "./archive";
import { createBackup, directoryWritable, downloadBackup, newRecoveryCode, normalizeRecoveryCode,
  verifyBackup, writeRotatingBackup, type BackupDirectory } from "./files";

export type BackupSettings = {
  group: string;
  key: SealedValue;
  sequence: number;
  directory?: BackupDirectory;
  last?: { name: string; date: string; digest: string; size: number };
  problem?: string;
};

const key = (user: AuthUser) => "contribution:computer:v1:" + owner(user);
export const statusEvent = "contribution-computer-backup";
export const changedEvent = "contribution-backup-changed";
export const readSettings = (user: AuthUser) => get<BackupSettings>(key(user));

async function persist(user: AuthUser, profile: BackupSettings) {
  await set(key(user), profile);
  window.dispatchEvent(new Event(statusEvent));
  try { localStorage.setItem(statusEvent, crypto.randomUUID()); } catch { /* The local status already changed. */ }
}

async function readCode(profile: BackupSettings) {
  if (profile.key?.encrypted !== 1) throw new Error("Clé de récupération indisponible.");
  return normalizeRecoveryCode(await openLocalValue<string>(profile.key));
}

// A random key per profile is never written next to the exported files.
export function recoveryCode(user: AuthUser) {
  return withBrowserLock(backupLock(user), async () => {
    requireOwner(user);
    const profile = await readSettings(user);
    const code = profile ? await readCode(profile) : newRecoveryCode();
    requireOwner(user);
    if (!profile) {
      await persist(user, { group: crypto.randomUUID(), sequence: 0, key: await sealLocalValue(code) });
    }
    return code;
  });
}

export function backupError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === "QuotaExceededError") return "Espace insuffisant pour la sauvegarde.";
    if (error.name === "NotAllowedError" || error.name === "SecurityError") return "Accès au dossier de sauvegarde requis.";
    return "Écriture impossible. Vérifiez le dossier et l’espace disponible.";
  }
  return error instanceof Error && !(error instanceof TypeError) ? error.message : "Sauvegarde impossible.";
}

export function changeDirectory(user: AuthUser, directory?: BackupDirectory) {
  return withBrowserLock(backupLock(user), async () => {
    requireOwner(user);
    const saved = await readSettings(user);
    if (!saved) throw new Error("Générez votre clé de récupération.");
    if (directory && !await directoryWritable(directory)) throw new Error("Accès au dossier de sauvegarde requis.");
    await persist(user, { ...saved, directory, last: undefined, problem: undefined });
  });
}

// Successful availability checks change timestamps without changing any work.
// Never let them rotate the three most recent useful copies off disk.
async function fingerprint(data: Awaited<ReturnType<typeof captureData>>) {
  const { workspace, auxiliary, layouts } = data;
  const value = JSON.stringify({
    workspace: { ...workspace, database: { ...workspace.database, syncMetadata: undefined } },
    auxiliary: { ...auxiliary, tasks: { ...auxiliary.tasks, cachedAt: null } }, layouts
  });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

export function saveBackup(user: AuthUser, mode: "auto" | "now" | "download") {
  return withBrowserLock(backupLock(user), async () => {
    requireOwner(user);
    const settings = await readSettings(user);
    const directory = mode === "download" ? undefined : settings?.directory;
    if (mode === "auto" && !directory) return;
    if (!settings || !directory && mode !== "download") throw new Error("Sauvegarde non configurée.");
    try {
      if (directory && !await directoryWritable(directory)) throw new Error("Accès au dossier de sauvegarde requis.");
      const code = await readCode(settings);
      const data = await captureData(user);
      const digest = directory ? await fingerprint(data) : "";
      if (directory && mode === "auto" && settings.last?.digest === digest && !settings.problem) {
        const last = await directory.getFileHandle(settings.last.name).then(handle => handle.getFile()).catch(() => null);
        if (last?.size === settings.last.size) {
          try { await verifyBackup(last, code); return; }
          catch { /* Replace a damaged copy even if its size is unchanged. */ }
        }
      }
      const createdAt = new Date().toISOString();
      const sequence = settings.sequence + 1;
      const file = await createBackup({
        format: 1, owner: owner(user), role: user.role, group: settings.group, sequence, createdAt, ...data
      }, code);
      requireOwner(user);
      // Reserve this generation before exporting it, including across tab loss.
      settings.sequence = sequence;
      await set(key(user), settings);
      if (!directory) {
        downloadBackup(file);
        return;
      }
      const name = await writeRotatingBackup(directory, settings.group, file, code);
      await persist(user, { ...settings, last: { name, date: createdAt, digest, size: file.size }, problem: undefined });
    } catch (error) {
      if (directory) await persist(user, { ...settings, problem: backupError(error) });
      throw error;
    }
  });
}
