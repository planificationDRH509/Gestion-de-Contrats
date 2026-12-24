// Portable v1 layout: authenticated format identifier, random 96-bit IV,
// UTF-8 JSON encrypted with AES-256-GCM (including its 128-bit tag).
const header = new TextEncoder().encode("CONTRIBUTION/1\r\n");
const ivSize = 12;
const overhead = header.length + ivSize + 16;
const maxSize = 256 * 1024 * 1024;
const mimeType = "application/octet-stream";
const generationPattern = /^(\d{10})-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-([0-9a-f]{24})\.contribution$/;

function hex(bytes: Uint8Array) {
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

export function newRecoveryCode() {
  return hex(crypto.getRandomValues(new Uint8Array(32))).toUpperCase().match(/.{8}/g)!.join("-");
}

export function normalizeRecoveryCode(code: string) {
  const digits = code.replace(/[\s-]/g, "");
  if (!/^[0-9a-f]{64}$/i.test(digits)) throw new Error("Clé de récupération invalide.");
  return digits.toUpperCase().match(/.{8}/g)!.join("-");
}

function recoveryKey(code: string) {
  const pairs = normalizeRecoveryCode(code).replace(/-/g, "").match(/../g)!;
  const bytes = Uint8Array.from(pairs, pair => parseInt(pair, 16));
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function createBackup(payload: unknown, code: string): Promise<Blob> {
  const key = await recoveryKey(code);
  const json = JSON.stringify(payload);
  if (!json) throw new Error("Sauvegarde vide.");
  const bytes = new TextEncoder().encode(json);
  if (bytes.length + overhead > maxSize) throw new Error("Sauvegarde trop volumineuse.");
  const iv = crypto.getRandomValues(new Uint8Array(ivSize));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: header }, key, bytes);
  return new Blob([header, iv, ciphertext], { type: mimeType });
}

function checkSize(file: Blob) {
  if (file.size <= overhead || file.size > maxSize) throw new Error("Taille du fichier de sauvegarde invalide.");
}

async function decrypt(file: Blob, key: CryptoKey, expectedIv?: string) {
  checkSize(file);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const iv = bytes.subarray(header.length, header.length + ivSize);
  if (bytes.length !== file.size || !header.every((byte, i) => bytes[i] === byte) ||
      (expectedIv && hex(iv) !== expectedIv)) throw new Error("Format de sauvegarde invalide ou non pris en charge.");
  try {
    return await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: header }, key,
      bytes.subarray(header.length + ivSize));
  } catch {
    throw new Error("Clé incorrecte ou fichier de sauvegarde endommagé.");
  }
}

export async function verifyBackup(file: Blob, code: string) {
  await decrypt(file, await recoveryKey(code));
}

export async function openBackup(file: Blob, code: string): Promise<unknown> {
  const plaintext = await decrypt(file, await recoveryKey(code));
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plaintext));
  } catch {
    throw new Error("Contenu de sauvegarde invalide.");
  }
}

type ReadWrite = { mode: "readwrite" };
export type BackupDirectory = FileSystemDirectoryHandle & {
  queryPermission(options: ReadWrite): Promise<PermissionState>;
  requestPermission(options: ReadWrite): Promise<PermissionState>;
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
};
type PickerWindow = Window & {
  showDirectoryPicker?: (options: ReadWrite & { id: string }) => Promise<BackupDirectory>;
};

export function canPickDirectory() {
  return typeof window !== "undefined" && typeof (window as PickerWindow).showDirectoryPicker === "function";
}

export async function pickDirectory(): Promise<BackupDirectory> {
  const browser = window as PickerWindow;
  if (!browser.showDirectoryPicker) throw new Error("Sélection de dossier indisponible dans ce navigateur.");
  return browser.showDirectoryPicker({ id: "contribution-backup", mode: "readwrite" });
}

export async function directoryWritable(directory: BackupDirectory, request = false) {
  const state = request
    ? await directory.requestPermission({ mode: "readwrite" })
    : await directory.queryPermission({ mode: "readwrite" });
  return state === "granted";
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

export function downloadBackup(file: Blob) {
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(file);
  // Explicit downloads stay outside every automatic rotation.
  anchor.download = `contribution-${timestamp()}.contribution`;
  document.body.appendChild(anchor);
  try { anchor.click(); }
  finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(anchor.href), 60_000);
  }
}

/** Caller serializes writes for this group. Only authenticated generations
 * in its exact namespace count towards retention, even after an interrupted save. */
export async function writeRotatingBackup(directory: BackupDirectory, group: string, file: Blob, code: string) {
  checkSize(file);
  if (!group || !await directoryWritable(directory)) throw new Error("Accès au dossier de sauvegarde requis.");
  const key = await recoveryKey(code);
  const scope = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(group));
  const prefix = `contribution-${hex(new Uint8Array(scope, 0, 16))}-`;
  const previous: { name: string; order: number; iv: string }[] = [];
  for await (const [name, entry] of directory.entries()) {
    if (entry.kind !== "file" || !name.startsWith(prefix)) continue;
    const match = generationPattern.exec(name.slice(prefix.length));
    if (match) previous.push({ name, order: Number(match[1]), iv: match[2] });
  }

  // The clock can move backwards or remain fixed across multiple saves.
  previous.sort((a, b) => b.order - a.order);
  const order = String((previous[0]?.order ?? 0) + 1).padStart(10, "0");
  if (order.length > 10) throw new Error("Dossier de sauvegarde saturé.");
  // A fresh name keeps the previous three versions intact through write, close
  // and an authenticated read from the actual file, even on a full disk.
  const iv = hex(new Uint8Array(await file.slice(header.length, header.length + ivSize).arrayBuffer()));
  const name = `${prefix}${order}-${timestamp()}-${iv}.contribution`;
  const handle = await directory.getFileHandle(name, { create: true });
  try {
    const writer = await handle.createWritable();
    try {
      await writer.write(file);
      await writer.close();
    } catch (error) {
      await writer.abort().catch(() => undefined);
      throw error;
    }
    const saved = await handle.getFile();
    if (saved.size !== file.size) throw new Error("Le fichier enregistré est incomplet.");
    await decrypt(saved, key, iv);
  } catch (error) {
    // Only discard the brand-new failed generation. A browser crash may
    // leave an incomplete file, which is excluded from future retention.
    await directory.removeEntry(name).catch(() => undefined);
    throw error;
  }

  if (previous.length < 3) return name;
  let verified = 1;
  for (const old of previous) {
    try {
      const handle = await directory.getFileHandle(old.name);
      await decrypt(await handle.getFile(), key, old.iv);
    } catch {
      // A damaged or unrelated file cannot replace a known good generation.
      continue;
    }
    if (++verified > 3) await directory.removeEntry(old.name);
  }
  return name;
}
