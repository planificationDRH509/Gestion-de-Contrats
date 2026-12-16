import { createStore, del, get, keys, setMany } from "idb-keyval";
import { openLocalValue, sealLocalValues, type SealedValue } from "../../data/local/deviceVault";
import { sqliteApiRequest } from "../../data/local/sqliteApiClient";
import { fetchAllPages } from "../../data/supabase/fetchAllPages";
import { getSupabaseClient } from "../../data/supabase/supabaseClient";
import { withBrowserLock } from "../../lib/browserLock";
import { loadStoredAuthSession, type AuthUser } from "../auth/auth";
import { hasPermission } from "../auth/permissions";

export type RoadmapPage = { dossier_id: string; id: string; pending?: boolean };
export type DraftPage = { id: string; image: string };
const store = createStore("contribution-roadmaps", "pages");
type PageKey = [string, string, string, string, "image" | "pending"];
const pageKey = (user: AuthUser, page: RoadmapPage, kind: PageKey[4]): PageKey =>
  [user.workspaceId, user.id, page.dossier_id, page.id, kind];
const localPath = (params: Record<string, string>) => "/dossiers/roadmaps/pages?" + new URLSearchParams(params);

// Re-encode each page separately, stripping photo metadata and bounding the upload size.
export async function prepareRoadmapPage(file: File): Promise<string> {
  if (!file.size || !file.type.startsWith("image/") || file.type === "image/svg+xml") throw new Error("Image invalide.");
  const url = URL.createObjectURL(file);
  const canvas = document.createElement("canvas");
  try {
    const photo = new Image();
    photo.src = url;
    await photo.decode();
    const scale = Math.min(1, 2400 / Math.max(photo.naturalWidth, photo.naturalHeight));
    canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image illisible.");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
    if (!image || image.length > 8388608) throw new Error("Image trop volumineuse.");
    return image;
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}

export async function saveRoadmapPages(user: AuthUser, dossierId: string, pages: DraftPage[]) {
  if (!hasPermission(user.role, "dossiers.manage")) throw new Error("Modification non autorisée.");
  if (import.meta.env.VITE_DATA_PROVIDER !== "supabase") {
    await sqliteApiRequest(localPath({ workspaceId: user.workspaceId, dossierId }), { method: "POST", body: { pages } });
    return;
  }
  // One transaction for the entire selection. Never put image bytes in the application query cache.
  const sealed = await sealLocalValues(pages.map(page => page.image));
  const records: [PageKey, SealedValue | true][] = [];
  pages.forEach(({ id }, i) => {
    const page = { id, dossier_id: dossierId };
    records.push([pageKey(user, page, "image"), sealed[i]], [pageKey(user, page, "pending"), true]);
  });
  await setMany(records, store);
}

export async function readRoadmapImage(user: AuthUser, page: RoadmapPage): Promise<string> {
  if (import.meta.env.VITE_DATA_PROVIDER !== "supabase") {
    return sqliteApiRequest(localPath({ workspaceId: user.workspaceId, dossierId: page.dossier_id, id: page.id }));
  }
  const local = await get<SealedValue>(pageKey(user, page, "image"), store);
  if (local) return openLocalValue<string>(local);
  const { data, error } = await getSupabaseClient().from("dossier_roadmaps").select("image")
    .match({ workspace_id: user.workspaceId, dossier_id: page.dossier_id, id: page.id }).single();
  if (error) throw error;
  return data.image;
}

async function sharedPages(workspaceId: string) {
  return fetchAllPages<RoadmapPage>(async (from, to) => {
    const { data, error, count } = await getSupabaseClient().from("dossier_roadmaps")
      .select("dossier_id,id", { count: "exact" }).eq("workspace_id", workspaceId)
      .order("dossier_id").order("id").range(from, to);
    if (error) throw error;
    return { items: data, total: count };
  });
}

export async function refreshRoadmaps(user: AuthUser) {
  const { workspaceId } = user;
  if (import.meta.env.VITE_DATA_PROVIDER !== "supabase") {
    return sqliteApiRequest<RoadmapPage[]>(localPath({ workspaceId }));
  }
  return withBrowserLock("roadmaps:" + workspaceId + ":" + user.id, async () => {
    const device = new Map<string, RoadmapPage>();
    for (const [workspace, owner, dossier_id, id, kind] of await keys<PageKey>(store)) {
      if (workspace !== workspaceId || owner !== user.id) continue;
      const key = JSON.stringify([dossier_id, id]);
      if (kind === "pending" || !device.has(key)) device.set(key, { dossier_id, id, pending: kind === "pending" });
    }
    if (!navigator.onLine) return [...device.values()];

    let shared: RoadmapPage[];
    try { shared = await sharedPages(workspaceId); }
    catch { return [...device.values()]; }

    // A previous upload can have succeeded even when the device lost the response.
    for (const page of shared) {
      const key = JSON.stringify([page.dossier_id, page.id]);
      if (device.get(key)?.pending) await del(pageKey(user, page, "pending"), store);
      device.delete(key);
    }
    for (const page of device.values()) {
      if (!page.pending || !hasPermission(user.role, "dossiers.manage")) continue;
      const image = await readRoadmapImage(user, page);
      const session = loadStoredAuthSession();
      if (session?.id !== user.id || session.workspaceId !== workspaceId || !navigator.onLine) break;
      const { error } = await getSupabaseClient().from("dossier_roadmaps").upsert({
        id: page.id, dossier_id: page.dossier_id, workspace_id: workspaceId, image
      }, { onConflict: "dossier_id,id", ignoreDuplicates: true });
      if (error) continue;
      await del(pageKey(user, page, "pending"), store);
      page.pending = false;
    }
    return [...shared, ...device.values()].sort((a, b) => a.id.localeCompare(b.id));
  });
}
