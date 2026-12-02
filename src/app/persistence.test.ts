// @vitest-environment node
import "fake-indexeddb/auto";
import { get, set } from "idb-keyval";
import { afterEach, expect, it, vi } from "vitest";
import * as vault from "../data/local/deviceVault";
import { createIDBPersister } from "./persistence";

const snapshot = (timestamp: number) => ({
  timestamp, buster: "v1", clientState: { mutations: [], queries: [] }
});

afterEach(() => { vi.restoreAllMocks(); });

it("encrypts just the latest full snapshot in a burst", async () => {
  const seal = vi.spyOn(vault, "sealLocalValue");
  const persister = createIDBPersister("burst");
  const writes = Array.from({ length: 20 }, (_, index) => persister.persistClient(snapshot(index)));
  await Promise.all(writes);
  expect(seal).toHaveBeenCalledTimes(1);
  expect(await get("burst")).toMatchObject({ encrypted: 1 });
  expect(await persister.restoreClient()).toEqual(snapshot(19));
});

it("orders overlapping writes, reads and removal, including a legacy cache", async () => {
  await set("order", snapshot(0));
  const persister = createIDBPersister("order");
  const legacy = persister.restoreClient();
  const initial = persister.persistClient(snapshot(1));
  const read = persister.restoreClient();
  const clear = persister.removeClient();
  const empty = persister.restoreClient();
  const last = persister.persistClient(snapshot(2));
  await Promise.all([initial, clear, last]);
  expect(await legacy).toEqual(snapshot(0));
  expect(await read).toEqual(snapshot(1));
  expect(await empty).toBeUndefined();
  expect(await persister.restoreClient()).toEqual(snapshot(2));
});

it("can persist again after an encrypted write fails", async () => {
  const persister = createIDBPersister("retry");
  vi.spyOn(vault, "sealLocalValue").mockRejectedValueOnce(new Error("write failed"));
  await expect(persister.persistClient(snapshot(1))).rejects.toThrow("write failed");
  await persister.persistClient(snapshot(2));
  expect(await persister.restoreClient()).toEqual(snapshot(2));
});
