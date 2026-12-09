import "fake-indexeddb/auto";
import { clear } from "idb-keyval";
import { beforeEach, afterEach, vi } from "vitest";
import { contractImportStore } from "../data/local/contractImportStorage";
import { readRecords, writeRecords } from "../data/local/recordStore";
import { flushLocalDbWrites } from "../data/local/localDb";

beforeEach(async () => {
  vi.restoreAllMocks();
  await flushLocalDbWrites().catch(() => undefined);
  await clear(contractImportStore);
  const existing = await readRecords();
  if (existing) await writeRecords(existing, { workspaces: [], applicants: [], contracts: [], dossiers: [], dossierAliases: [], tags: [], contractTags: [], contractLists: [], cachedListWorkspaces: [], printJobs: [], outbox: [], syncMetadata: {} });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await flushLocalDbWrites().catch(() => undefined);
});
