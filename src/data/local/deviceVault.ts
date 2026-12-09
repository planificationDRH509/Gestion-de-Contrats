import { get, update } from "idb-keyval";

export type SealedValue = { encrypted: 1; iv: Uint8Array; ciphertext: ArrayBuffer };
const KEY = "contribution-device-key-v1";

let pendingKey: Promise<CryptoKey> | null = null;
function deviceKey(): Promise<CryptoKey> {
  return pendingKey ??= loadDeviceKey().finally(() => { pendingKey = null; });
}

async function loadDeviceKey(): Promise<CryptoKey> {
  const stored = await get<CryptoKey>(KEY);
  if (stored) return stored;
  const generated = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  // IndexedDB serializes the updater, so two tabs cannot replace each other's key.
  await update<CryptoKey>(KEY, current => current ?? generated);
  return (await get<CryptoKey>(KEY))!;
}

export async function sealLocalValue(value: unknown): Promise<SealedValue> {
  const key = await deviceKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(value)));
  return { encrypted: 1, iv, ciphertext };
}

export async function openLocalValue<T>(value: SealedValue | T): Promise<T> {
  if (!value || typeof value !== "object" || !("encrypted" in value) || value.encrypted !== 1) return value as T;
  const envelope = value as SealedValue;
  const key = await get<CryptoKey>(KEY);
  if (!key) throw new Error("Clé du cache local introuvable. Les données ont été conservées.");
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(envelope.iv) }, key, envelope.ciphertext);
  return JSON.parse(new TextDecoder().decode(plaintext)) as T;
}

// Bulk import snapshots share one key lookup and bound crypto concurrency.
// Existing single-value consumers retain their original API and behavior.
export async function sealLocalValues(values: unknown[]): Promise<SealedValue[]> {
  const key = await deviceKey();
  return mapLocalValues(values, async value => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(value)));
    return { encrypted: 1 as const, iv, ciphertext };
  });
}

export async function openLocalValues<T>(values: (SealedValue | T)[]): Promise<T[]> {
  if (!values.length) return [];
  const key = await get<CryptoKey>(KEY);
  return mapLocalValues(values, async value => {
    if (!value || typeof value !== "object" || !("encrypted" in value) || value.encrypted !== 1) return value as T;
    if (!key) throw new Error("Clé du cache local introuvable. Les données ont été conservées.");
    const envelope = value as SealedValue;
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(envelope.iv) }, key, envelope.ciphertext);
    return JSON.parse(new TextDecoder().decode(plaintext)) as T;
  });
}

async function mapLocalValues<T, R>(values: T[], map: (value: T) => Promise<R>): Promise<R[]> {
  const result: R[] = [];
  for (let offset = 0; offset < values.length; offset += 32) result.push(...await Promise.all(values.slice(offset, offset + 32).map(map)));
  return result;
}
