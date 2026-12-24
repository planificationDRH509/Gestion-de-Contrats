// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import {
  canPickDirectory, createBackup, directoryWritable, newRecoveryCode, normalizeRecoveryCode,
  openBackup, pickDirectory, writeRotatingBackup, type BackupDirectory
} from "./files";

function disk() {
  const entries = new Map<string, Blob>();
  const state = { fail: "", granted: true };
  const writer = {
    queryPermission: vi.fn(async () => state.granted ? "granted" : "denied"),
    requestPermission: vi.fn(async () => "granted"),
    async *entries() { for (const name of entries.keys()) yield [name, { kind: "file" }]; },
    async getFileHandle(name: string, options?: { create: boolean }) {
      if (options?.create && !entries.has(name)) entries.set(name, new Blob());
      return {
        getFile: async () => entries.get(name),
        createWritable: async () => ({
          write: async (file: Blob) => {
            if (state.fail === "full") throw new Error("full");
            if (state.fail === "corrupt") {
              const bytes = new Uint8Array(await file.arrayBuffer());
              bytes[bytes.length - 1] ^= 1;
              entries.set(name, new Blob([bytes]));
            } else entries.set(name, file);
          },
          close: async () => undefined,
          abort: async () => undefined
        })
      };
    },
    async removeEntry(name: string) { entries.delete(name); }
  };
  const directory = writer as unknown as BackupDirectory;
  return { directory, entries, state, writer };
}

afterEach(() => { vi.unstubAllGlobals(); });

it("restores from the recovery code alone with a fresh IV for every file", async () => {
  const code = newRecoveryCode();
  const compact = code.toLowerCase().replace(/-/g, " ");
  expect(normalizeRecoveryCode(compact)).toBe(code);
  const payload = { name: "Élève du ministère", outbox: [{ id: "id-stable" }] };
  const a = await createBackup(payload, code);
  const b = await createBackup(payload, code);
  expect(await a.text()).not.toContain("ministère");
  expect(new Uint8Array(await a.arrayBuffer())).not.toEqual(new Uint8Array(await b.arrayBuffer()));
  expect(await openBackup(a, compact)).toEqual(payload);
  await expect(openBackup(a, newRecoveryCode())).rejects.toThrow(/incorrecte/);
  await expect(openBackup(a, "incomplet")).rejects.toThrow(/invalide/);
});

it("rejects truncation, altered metadata and altered encrypted bytes", async () => {
  const code = newRecoveryCode();
  const file = await createBackup({ important: true }, code);
  for (const offset of [0, 17, file.size - 1]) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    bytes[offset] ^= 1;
    await expect(openBackup(new Blob([bytes]), code)).rejects.toThrow();
  }
  await expect(openBackup(file.slice(0, -1), code)).rejects.toThrow();
  await expect(openBackup({ size: 300 * 1024 * 1024 } as Blob, code)).rejects.toThrow(/Taille/);
});

it("requests directory access only on an explicit action", async () => {
  const { directory, writer, state } = disk();
  state.granted = false;
  expect(canPickDirectory()).toBe(false);
  const showDirectoryPicker = vi.fn(async () => directory);
  vi.stubGlobal("window", { showDirectoryPicker });
  expect(canPickDirectory()).toBe(true);
  expect(await pickDirectory()).toBe(directory);
  expect(await directoryWritable(directory)).toBe(false);
  expect(writer.requestPermission).not.toHaveBeenCalled();
  expect(await directoryWritable(directory, true)).toBe(true);
  expect(writer.requestPermission).toHaveBeenCalledWith({ mode: "readwrite" });
});

it("keeps three valid versions per scope, unrelated files and every earlier version after failure", async () => {
  const { directory, state, entries } = disk();
  const code = newRecoveryCode();
  entries.set("notes.contribution", new Blob(["privé"]));
  const save = async (i: number, group = "utilisateur") => {
    vi.setSystemTime(Date.UTC(2026, 11, 20, 0, 0, i));
    return writeRotatingBackup(directory, group, await createBackup({ i }, code), code);
  };
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const other = await save(0, "autre");
    const first = await save(1);
    const second = await save(2);
    const third = await save(3);
    expect(first).not.toContain("utilisateur");
    state.fail = "full";
    await expect(save(4)).rejects.toThrow("full");
    state.fail = "corrupt";
    await expect(save(5)).rejects.toThrow();
    expect([first, second, third].every(name => entries.has(name))).toBe(true);
    expect(entries.size).toBe(5);
    state.fail = "";
    const newest = await save(6);
    expect(entries.has(first)).toBe(false);
    expect(entries.has(other)).toBe(true);
    expect(entries.has("notes.contribution")).toBe(true);
    expect(entries.size).toBe(5);
    for (const [name, i] of [[second, 2], [third, 3], [newest, 6]] as const) {
      expect(await openBackup(entries.get(name)!, code)).toEqual({ i });
    }
  } finally { vi.useRealTimers(); }
});

it("ignores unreadable generations and other keys even when timestamps tie", async () => {
  const { directory, entries } = disk();
  const code = newRecoveryCode();
  const save = async (i: number, key = code) =>
    writeRotatingBackup(directory, "same-group", await createBackup({ i }, key), key);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const first = await save(1);
    const broken = await save(2);
    const third = await save(3);
    entries.set(broken, entries.get(broken)!.slice(0, -1));
    const otherKey = await save(4, newRecoveryCode());
    const fourth = await save(5);
    expect(entries.has(first)).toBe(true);
    vi.setSystemTime(Date.now() - 86_400_000);
    const fifth = await save(6);
    expect([...entries.keys()]).toEqual([broken, third, otherKey, fourth, fifth]);
  } finally { vi.useRealTimers(); }
});
