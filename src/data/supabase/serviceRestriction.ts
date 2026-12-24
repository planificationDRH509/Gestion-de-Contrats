import { useSyncExternalStore } from "react";
import { withBrowserLock } from "../../lib/browserLock";
import { SYNC_INTERVAL_MS } from "../../lib/syncInterval";

// Share a retry date or a pending replay marker, never credentials or edits.
const changed = "contribution-supabase-restriction";
const fallback = new Map<string, number>();
const pendingReplay = -1;
export const PROBE_HEADER = "x-contribution-recovery-check";

function projectOrigin() {
  const url = import.meta.env.VITE_SUPABASE_URL;
  return url ? new URL(url).origin : "";
}

const keyFor = (origin: string) => `contribution:restriction:${origin}`;
function deadline(origin: string) {
  const key = keyFor(origin);
  if (fallback.has(key)) return fallback.get(key)!;
  try { return Number(localStorage.getItem(key)) || 0; }
  catch { return 0; }
}

function update(origin: string, retryAt: number) {
  const key = keyFor(origin);
  try {
    if (retryAt) localStorage.setItem(key, String(retryAt));
    else localStorage.removeItem(key);
    fallback.delete(key);
  } catch {
    fallback.set(key, retryAt);
  }
  window.dispatchEvent(new Event(changed));
}

export function isSupabaseRestricted(origin = projectOrigin()) {
  return deadline(origin) > 0;
}

// Called only under the outbox lock, after refreshing the durable queue. Leave
// the marker intact across reloads, storage errors and a second restriction.
export async function beforeReplay(save: (origin: string) => Promise<void>) {
  const origin = projectOrigin();
  if (deadline(origin) !== pendingReplay) return;
  await save(origin);
  if (deadline(origin) === pendingReplay) update(origin, 0);
}

function subscribe(notify: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === keyFor(projectOrigin()) || event.key === null) notify();
  };
  window.addEventListener(changed, notify);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(changed, notify);
    window.removeEventListener("storage", storage);
  };
}

export function useSupabaseRestriction() {
  return useSyncExternalStore(subscribe, isSupabaseRestricted, () => false);
}

export function restrictionError() {
  // PostgREST wraps fetch exceptions in plain objects, retaining their message.
  return new TypeError("Network request temporarily unavailable (HTTP 402).");
}

export async function checkServiceResponse(origin: string, response: Response) {
  if (response.status === 402) {
    if (!isSupabaseRestricted(origin)) update(origin, Date.now() + SYNC_INTERVAL_MS);
    throw restrictionError();
  }
  return response;
}

export async function fetchSupabaseFunction(url: string) {
  const origin = projectOrigin();
  if (isSupabaseRestricted(origin)) throw restrictionError();
  return checkServiceResponse(origin, await fetch(url));
}

// An authenticated login also establishes that the restriction is over.
export function resumeAfterLogin() {
  if (isSupabaseRestricted()) update(projectOrigin(), pendingReplay);
}

// Reuse the normal account query. Never try a write to find out if the service
// is back. Serialize checks, including across tabs, and re-read inside the lock.
export async function checkRestrictedService(checkAccount: () => Promise<boolean>, force = false) {
  const origin = projectOrigin();
  const due = () => {
    const at = deadline(origin);
    return navigator.onLine && at > 0 && (force || at <= Date.now() || at > Date.now() + SYNC_INTERVAL_MS);
  };
  if (!due()) return;
  await withBrowserLock(keyFor(origin), async () => {
    if (!due()) return;
    const next = Date.now() + SYNC_INTERVAL_MS;
    update(origin, next);
    if (await checkAccount() && deadline(origin) === next) update(origin, pendingReplay);
  });
}
