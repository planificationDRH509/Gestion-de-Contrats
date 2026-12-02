import { sealLocalValue, openLocalValue } from "../data/local/deviceVault";
import { del, get, set } from "idb-keyval";
import type { PersistedClient, Persister } from "@tanstack/react-query-persist-client";

/**
 * Creates an IndexedDB persister for TanStack Query.
 * This is better than localStorage for large datasets and persistent cache.
 */
export function createIDBPersister(idbKey: string = "react-query-cache"): Persister {
  let tail = Promise.resolve();
  let pending: { client: PersistedClient; written: Promise<void> } | undefined;

  function enqueue<T>(operation: () => Promise<T>) {
    const result = tail.then(operation);
    // A failed operation still rejects its caller, while later operations can run.
    tail = result.then(() => {}, () => {});
    return result;
  }

  return {
    persistClient: (client) => {
      // Each snapshot contains the entire cache. Only the latest snapshot in a
      // burst needs encryption before the next read, removal or write begins.
      if (pending) {
        pending.client = client;
        return pending.written;
      }
      const batch = {
        client,
        written: enqueue(async () => {
          if (pending === batch) pending = undefined;
          await set(idbKey, await sealLocalValue(batch.client));
        })
      };
      pending = batch;
      return batch.written;
    },
    restoreClient: () => {
      pending = undefined;
      return enqueue(async () => {
        const value = await get(idbKey);
        if (!value) return undefined;
        const client = await openLocalValue<PersistedClient>(value);
        if (!value.encrypted) await set(idbKey, await sealLocalValue(client));
        return client;
      });
    },
    removeClient: () => {
      pending = undefined;
      return enqueue(() => del(idbKey));
    },
  };
}

export const cachePersister = createIDBPersister();
