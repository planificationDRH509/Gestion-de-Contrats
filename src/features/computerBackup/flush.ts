// The desktop scheduler owns the pending write. Let an explicit sign-out
// finish it while the active account can still open its local stores.
let pending: (() => Promise<void>) | undefined;

export function registerBackupFlush(flush: () => Promise<void>) {
  pending = flush;
  return () => { if (pending === flush) pending = undefined; };
}

export async function finishPendingBackup() {
  await pending?.();
}
