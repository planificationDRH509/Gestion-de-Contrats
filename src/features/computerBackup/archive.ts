import { get, set } from "idb-keyval";
import { z } from "zod";
import { withBrowserLock } from "../../lib/browserLock";
import { parseFiscalYear } from "../../lib/contractFiscalYear";
import { layoutSchema } from "../lists/useListOrder";
import { loadStoredAuthSession, type AuthUser } from "../auth/auth";
import { readAccountLockout } from "../auth/accountLockout";
import { assertWorkspaceShape, captureWorkspace, restoreWorkspace, validateWorkspace } from "./workspace";
import { assertAuxiliaryShape, captureAuxiliary, restoreAuxiliary, validateAuxiliary } from "./auxiliary";
import { openBackup } from "./files";

const project = () => import.meta.env.VITE_SUPABASE_URL ?? "";
export const owner = (user: AuthUser) => JSON.stringify([project(), user.workspaceId, user.id]);
export const backupLock = (user: AuthUser) => "computer-backup:" + owner(user);
const lotPrefix = (user: AuthUser) => JSON.stringify([user.workspaceId, user.id]).slice(0, -1) + ",";

export function requireOwner(user: AuthUser) {
  const active = loadStoredAuthSession();
  if (!active || !user.taskSessionToken || active.taskSessionToken !== user.taskSessionToken ||
      active.id !== user.id || active.workspaceId !== user.workspaceId || active.role !== user.role ||
      localStorage.getItem("contribution_manual_lock") === user.id || readAccountLockout(user.id).suspended) {
    throw new Error("Session indisponible. Rouvrez la sauvegarde depuis votre compte.");
  }
}

const layout = z.object({
  year: z.string().refine(value => Boolean(parseFiscalYear(value))),
  current: layoutSchema, base: layoutSchema.optional()
});
type Layout = z.infer<typeof layout>;

function lotLayouts(user: AuthUser): Layout[] {
  const prefix = lotPrefix(user);
  const years = new Set<string>();
  for (const key of Object.keys(localStorage)) {
    for (const name of ["lot-order:", "lot-magnets:", "lot-synced:"]) {
      if (!key.startsWith(name + prefix)) continue;
      const year = JSON.parse(key.slice(name.length))[2];
      if (typeof year === "string" && parseFiscalYear(year)) years.add(year);
    }
  }
  return [...years].sort().map(year => {
    const key = JSON.stringify([user.workspaceId, user.id, year]);
    const base = localStorage.getItem("lot-synced:" + key);
    return layout.parse({ year, base: base ? JSON.parse(base) : undefined, current: {
      ids: JSON.parse(localStorage.getItem("lot-order:" + key) ?? "[]"),
      magnets: JSON.parse(localStorage.getItem("lot-magnets:" + key) ?? "[]")
    } });
  });
}

function layoutWrites(user: AuthUser, layouts: Layout[]) {
  const existing = new Map(lotLayouts(user).map(item => [item.year, item]));
  const writes = new Map<string, string>();
  for (const item of layouts) {
    const saved = existing.get(item.year);
    const key = JSON.stringify([user.workspaceId, user.id, item.year]);
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    if (saved && (same(saved.current, item.current) || same(item.current, item.base))) continue;
    // Never replace a newer layout or reattach lots removed on another device.
    if (saved && !same(saved.current, item.base)) {
      throw new Error("L’ordre des lots ou les aimants ont été modifiés. Restauration interrompue.");
    }
    if (item.base) writes.set("lot-synced:" + key, JSON.stringify(item.base));
    writes.set("lot-order:" + key, JSON.stringify(item.current.ids));
    writes.set("lot-magnets:" + key, JSON.stringify(item.current.magnets));
  }
  return writes;
}

export async function captureData(user: AuthUser) {
  requireOwner(user);
  const [workspace, auxiliary] = await Promise.all([captureWorkspace(user), captureAuxiliary(user)]);
  requireOwner(user);
  assertWorkspaceShape(user, workspace);
  assertAuxiliaryShape(user, auxiliary);
  return { workspace, auxiliary, layouts: lotLayouts(user) };
}

const schema = z.object({
  format: z.literal(1), owner: z.string(), role: z.string(), group: z.string().uuid(),
  sequence: z.number().int().positive().safe(), createdAt: z.string().datetime(),
  workspace: z.unknown(), auxiliary: z.unknown(), layouts: z.array(layout)
}).strict();

export async function readArchive(user: AuthUser, file: Blob, code: string) {
  requireOwner(user);
  const parsed = schema.safeParse(await openBackup(file, code));
  if (!parsed.success) throw new Error("Fichier de sauvegarde incompatible.");
  const archive = parsed.data;
  if (archive.owner !== owner(user) || archive.role !== user.role && user.role !== "admin") {
    throw new Error("Ce fichier appartient à un autre compte, espace ou niveau d’accès.");
  }
  requireOwner(user);
  return archive;
}

// Use the same lock order as the automatic recovery path. The secondary
// stores use their own transactional locks and keep all operation IDs.
function exclusive<T>(user: AuthUser, run: () => Promise<T>) {
  const locks = [backupLock(user), "contract-import-run:" + user.workspaceId, "workspace-recovery:" + user.workspaceId,
    "workspace-download:" + user.workspaceId, "outbox-sync", "lot-magnets:" + lotPrefix(user)];
  const enter = (i: number): Promise<T> =>
    i === locks.length ? run() : withBrowserLock(locks[i], () => enter(i + 1));
  return enter(0);
}

export function restoreData(user: AuthUser, archive: z.infer<typeof schema>) {
  return exclusive(user, async () => {
    requireOwner(user);
    if (archive.owner !== owner(user) || archive.role !== user.role && user.role !== "admin") throw new Error("Compte de sauvegarde incompatible.");
    const receipt = "contribution:restored:" + owner(user) + ":" + archive.group;
    const latest = await get<number>(receipt) ?? 0;
    if (latest === archive.sequence) return false;
    if (latest > archive.sequence) throw new Error("Une version plus récente a déjà été restaurée.");
    await validateWorkspace(user, archive.workspace);
    await validateAuxiliary(user, archive.auxiliary);
    layoutWrites(user, archive.layouts);
    requireOwner(user);
    await restoreWorkspace(user, archive.workspace);
    requireOwner(user);
    await restoreAuxiliary(user, archive.auxiliary);
    requireOwner(user);
    for (const [key, value] of layoutWrites(user, archive.layouts)) {
      localStorage.setItem(key, value);
      if (key.startsWith("lot-magnets:")) {
        window.dispatchEvent(new CustomEvent("lot-magnets-downloaded", { detail: key.slice("lot-magnets:".length) }));
      }
    }
    // A retry after an interrupted import remains possible. Only completed
    // restores advance this watermark, independently of the browser's clock.
    await set(receipt, archive.sequence);
    window.dispatchEvent(new CustomEvent("contribution-offline-sync", { detail: { external: true, queued: true } }));
    window.dispatchEvent(new Event("contribution-backup-changed"));
    return true;
  });
}
