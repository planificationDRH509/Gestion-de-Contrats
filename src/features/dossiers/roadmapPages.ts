import { isSupabaseRestricted } from "../../data/supabase/serviceRestriction";
import { createStore, del, get, keys, setMany } from "idb-keyval";
import { openLocalValue, sealLocalValues, type SealedValue } from "../../data/local/deviceVault";
import { sqliteApiRequest } from "../../data/local/sqliteApiClient";
import { fetchAllPages } from "../../data/supabase/fetchAllPages";
import { getSupabaseClient } from "../../data/supabase/supabaseClient";
import { withBrowserLock } from "../../lib/browserLock";
import { loadStoredAuthSession, type AuthUser } from "../auth/auth";
import { hasPermission } from "../auth/permissions";

export type RoadmapTarget = string | string[];
export type RoadmapPage = { id: string; pending?: boolean } & ({ dossier_id: string } | { contract_ids: string[] });
export const pageTarget = (page: RoadmapPage) => "contract_ids" in page ? page.contract_ids : page.dossier_id;
export const pageRef = (target: RoadmapTarget, id: string, pending: boolean): RoadmapPage =>
  Array.isArray(target) ? { contract_ids: target, id, pending } : { dossier_id: target, id, pending };
export type DraftPage = { id: string; image: string };
const store = createStore("contribution-roadmaps", "pages");
const contractStore = createStore("contribution-contract-roadmaps", "pages");
type PageKey = [string, string, RoadmapTarget, string, "image" | "pending"];
const pageKey = (user: AuthUser, page: RoadmapPage, kind: PageKey[4]): PageKey =>
  [user.workspaceId, user.id, pageTarget(page), page.id, kind];
const localPath = (contracts: boolean, params: Record<string, string>) =>
  (contracts ? "/contracts" : "/dossiers") + "/roadmaps/pages?" + new URLSearchParams(params);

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

export async function saveRoadmapPages(user: AuthUser, target: RoadmapTarget, pages: DraftPage[]) {
  const contracts = Array.isArray(target);
  if (contracts && (!target.length || target.some(id => !id) || new Set(target).size !== target.length)) throw new Error("Sélection invalide.");
  if (!hasPermission(user.role, contracts ? "contracts.edit" : "dossiers.manage")) throw new Error("Modification non autorisée.");
  if (import.meta.env.VITE_DATA_PROVIDER !== "supabase") {
    const params = { workspaceId: user.workspaceId, ...(!contracts && { dossierId: target }) };
    await sqliteApiRequest(localPath(contracts, params), { method: "POST", body: { pages, contractIds: contracts ? target : undefined } });
    return;
  }
  // One transaction for the entire selection. Never put image bytes in the application query cache.
  const sealed = await sealLocalValues(pages.map(page => page.image));
  const records: [PageKey, SealedValue | true][] = [];
  pages.forEach(({ id }, i) => {
    const page = pageRef(target, id, true);
    records.push([pageKey(user, page, "image"), sealed[i]], [pageKey(user, page, "pending"), true]);
  });
  await setMany(records, contracts ? contractStore : store);
}

export async function readRoadmapImage(user: AuthUser, page: RoadmapPage): Promise<string> {
  if (import.meta.env.VITE_DATA_PROVIDER !== "supabase") {
    return sqliteApiRequest(localPath("contract_ids" in page, { workspaceId: user.workspaceId, id: page.id,
      ...("dossier_id" in page && { dossierId: page.dossier_id }) }));
  }
  const local = await get<SealedValue>(pageKey(user, page, "image"), "contract_ids" in page ? contractStore : store);
  if (local) return openLocalValue<string>(local);
  const client = getSupabaseClient();
  const scope = { workspace_id: user.workspaceId, id: page.id };
  const { data, error } = "contract_ids" in page
    ? await client.from("contract_roadmaps").select("image").match(scope).single()
    : await client.from("dossier_roadmaps").select("image").match({ ...scope, dossier_id: page.dossier_id }).single();
  if (error) throw error;
  return data.image;
}

async function sharedPages(workspaceId: string, contracts: boolean) {
  return fetchAllPages<RoadmapPage>(async (from, to) => {
    const { data, error, count } = contracts
      ? await getSupabaseClient().from("contract_roadmaps").select("contract_ids,id", { count: "exact" })
        .eq("workspace_id", workspaceId).order("id").range(from, to)
      : await getSupabaseClient().from("dossier_roadmaps")
      .select("dossier_id,id", { count: "exact" }).eq("workspace_id", workspaceId)
      .order("dossier_id").order("id").range(from, to);
    if (error) throw error;
    return { items: data, total: count };
  });
}

export async function refreshRoadmaps(user: AuthUser, contracts = false) {
  const cache = contracts ? contractStore : store;
  const { workspaceId } = user;
  if (import.meta.env.VITE_DATA_PROVIDER !== "supabase") {
    return sqliteApiRequest<RoadmapPage[]>(localPath(contracts, { workspaceId }));
  }
  return withBrowserLock((contracts ? "contract-roadmaps:" : "roadmaps:") + workspaceId + ":" + user.id, async () => {
    const device = new Map<string, RoadmapPage>();
    for (const [workspace, owner, target, id, kind] of await keys<PageKey>(cache)) {
      if (workspace !== workspaceId || owner !== user.id) continue;
      const key = JSON.stringify([target, id]);
      if (kind === "pending" || !device.has(key)) device.set(key, pageRef(target, id, kind === "pending"));
    }
    const localPages = () => [...device.values()].sort((a, b) => a.id.localeCompare(b.id));
    if (!navigator.onLine || isSupabaseRestricted()) return localPages();

    let shared: RoadmapPage[];
    try { shared = await sharedPages(workspaceId, contracts); }
    catch { return localPages(); }

    // A previous upload can have succeeded even when the device lost the response.
    for (const page of shared) {
      const key = JSON.stringify([pageTarget(page), page.id]);
      if (device.get(key)?.pending) await del(pageKey(user, page, "pending"), cache);
      device.delete(key);
    }
    for (const page of device.values()) {
      if (!page.pending || !hasPermission(user.role, contracts ? "contracts.edit" : "dossiers.manage")) continue;
      const image = await readRoadmapImage(user, page);
      const session = loadStoredAuthSession();
      if (session?.id !== user.id || session.workspaceId !== workspaceId || !navigator.onLine || isSupabaseRestricted()) break;
      const row = { id: page.id, workspace_id: workspaceId, image };
      const { error } = "contract_ids" in page
        ? await getSupabaseClient().from("contract_roadmaps").upsert({ ...row, contract_ids: page.contract_ids },
          { onConflict: "workspace_id,id", ignoreDuplicates: true })
        : await getSupabaseClient().from("dossier_roadmaps").upsert({ ...row, dossier_id: page.dossier_id },
          { onConflict: "dossier_id,id", ignoreDuplicates: true });
      if (error) continue;
      await del(pageKey(user, page, "pending"), cache);
      page.pending = false;
    }
    return [...shared, ...device.values()].sort((a, b) => a.id.localeCompare(b.id));
  });
}
