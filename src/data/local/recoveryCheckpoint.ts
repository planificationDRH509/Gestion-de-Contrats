import { get, set } from "idb-keyval";
import type { OutboxItem } from "../types";
import { openLocalValue, sealLocalValue, type SealedValue } from "./deviceVault";
import { equalRecords } from "./recordStore";

type Checkpoint = { savedAt: string; operations: OutboxItem[] };
const key = (origin: string) => "contribution:recovery:v1:" + origin;

// Keep only the last non-empty emergency queue, outside the active store. It
// must never be replayed automatically: some entries may already have receipts.
export async function readRecoveryCheckpoint(origin: string) {
  const sealed = await get<SealedValue>(key(origin));
  if (!sealed) return;
  return openLocalValue<Checkpoint>(sealed);
}

export async function saveRecoveryCheckpoint(origin: string, operations: OutboxItem[]) {
  if (!operations.length) return;
  // A second outage during replay leaves a subset of the original queue.
  // Keep the already verified copy including the acknowledged prefix.
  const previous = await readRecoveryCheckpoint(origin);
  if (previous) {
    const saved = new Map(previous.operations.map(item => [item.id, item]));
    if (operations.every(item => equalRecords(saved.get(item.id), item))) return;
  }
  const checkpoint: Checkpoint = { savedAt: new Date().toISOString(), operations };
  const sealed = await sealLocalValue(checkpoint);
  await set(key(origin), sealed);
  if (!equalRecords(await readRecoveryCheckpoint(origin), checkpoint)) {
    throw new Error("Vérification de la copie de reprise impossible.");
  }
}
