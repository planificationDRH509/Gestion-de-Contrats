import { useEffect, useState } from "react";
import { z } from "zod";
import { createId } from "../../lib/uuid";
import type { ContractList } from "./listModel";

const magnetColors = ["#087e73", "#4655be", "#b33f66", "#aa561c", "#7450ac", "#206b9e"] as const;
const magnetSchema = z.object({
  id: z.string().min(1), name: z.string(), color: z.enum(magnetColors), ids: z.array(z.string())
});
export const layoutSchema = z.object({ ids: z.array(z.string()), magnets: z.array(magnetSchema) });
type SavedMagnet = z.infer<typeof magnetSchema>;
export type LotMagnet = SavedMagnet & { label: string };
export type LotBlock = { key: string; magnet?: LotMagnet; lots: ContractList[] };

function read(key: string) {
  function array<T>(name: string, schema: z.ZodType<T>): T[] {
    try {
      return schema.array().parse(JSON.parse(localStorage.getItem(name + key) ?? "[]"));
    } catch { return []; }
  }
  return { key, ids: array("lot-order:", z.string()), magnets: array("lot-magnets:", magnetSchema) };
}

function lotBlocks(ordered: ContractList[], magnets: SavedMagnet[]): LotBlock[] {
  const byId = new Map(ordered.map(list => [list.id, list]));
  const grouped = new Map<string, LotBlock>();
  for (const [index, magnet] of magnets.entries()) {
    const ids = [...new Set(magnet.ids)].filter(id => byId.has(id) && !grouped.has(id));
    const label = magnet.name || (magnets.length > 1 ? `Aimant ${index + 1}` : "Aimant");
    const block = { key: "magnet:" + magnet.id, magnet: { ...magnet, ids, label }, lots: ids.map(id => byId.get(id)!) };
    for (const id of ids) grouped.set(id, block);
  }
  const blocks: LotBlock[] = [];
  for (const list of ordered) {
    const group = grouped.get(list.id);
    if (!group) blocks.push({ key: "lot:" + list.id, lots: [list] });
    else if (list.id === group.lots[0].id) blocks.push(group);
  }
  return blocks;
}

export function useListOrder(lists: ContractList[], workspaceId: string, userId: string, year: string) {
  const key = JSON.stringify([workspaceId, userId, year]);
  const [saved, setSaved] = useState(() => read(key));
  const current = saved.key === key ? saved : read(key);

  useEffect(() => {
    function downloaded(event: Event) {
      if ((event as CustomEvent).detail === key) setSaved(read(key));
    }
    function refresh(event: StorageEvent) {
      if (!event.key || event.key === "lot-order:" + key || event.key === "lot-magnets:" + key) setSaved(read(key));
    }
    window.addEventListener("storage", refresh);
    window.addEventListener("lot-magnets-downloaded", downloaded);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("lot-magnets-downloaded", downloaded);
    };
  }, [key]);

  const rank = new Map(current.ids.map((id, index) => [id, index]));
  const ordered = [...lists].sort((a, b) =>
    (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1)
    || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  const blocks = lotBlocks(ordered, current.magnets);
  const magnets = blocks.flatMap(block => block.magnet ? [block.magnet] : []);

  function save(ids: string[], next = current.magnets) {
    setSaved({ key, ids, magnets: next });
    try {
      if (next !== current.magnets) localStorage.setItem("lot-magnets:" + key, JSON.stringify(next));
      if (ids !== current.ids) localStorage.setItem("lot-order:" + key, JSON.stringify(ids));
      window.dispatchEvent(new Event("contribution-backup-changed"));
      if (next.length || current.magnets.length) window.dispatchEvent(new Event("lot-magnets-edited"));
    } catch { /* Keep personal preferences in memory when browser storage is blocked. */ }
  }

  function move(visible: LotBlock[], from: string, to: string) {
    const start = visible.findIndex(block => block.key === from);
    const end = visible.findIndex(block => block.key === to);
    if (start < 0 || end < 0 || start === end) return;
    // Move whole blocks, including members hidden by a filter. Other slots stay put.
    const slots = new Set(visible.map(block => block.key));
    const moved = blocks.filter(block => slots.has(block.key));
    moved.splice(end, 0, ...moved.splice(start, 1));
    let next = 0;
    save(blocks.flatMap(block => (slots.has(block.key) ? moved[next++] : block).lots.map(lot => lot.id)));
  }

  function attach(listId: string, targetId?: string) {
    if (magnets.some(m => m.ids.includes(listId))) return;
    if (!targetId) {
      const color = magnetColors.find(c => !magnets.some(m => m.color === c)) ?? magnetColors[magnets.length % magnetColors.length];
      const magnet = { id: createId(), name: "", color, ids: [listId] };
      save(current.ids, [...current.magnets, magnet]);
      return;
    }
    const target = magnets.find(m => m.id === targetId);
    if (!target) return;
    const ids = blocks.flatMap(block => block.lots.map(lot => lot.id)).filter(id => id !== listId);
    ids.splice(ids.indexOf(target.ids[target.ids.length - 1]) + 1, 0, listId);
    save(ids, current.magnets.map(m => m.id === targetId ? { ...m, ids: [...m.ids, listId] } : m));
  }

  function detach(listId: string) {
    const ids = blocks.flatMap(block => {
      const members = block.lots.map(lot => lot.id);
      return members.includes(listId) ? [...members.filter(id => id !== listId), listId] : members;
    });
    save(ids, current.magnets.map(m => ({ ...m, ids: m.ids.filter(id => id !== listId) })).filter(m => m.ids.length));
  }

  function rename(id: string, name: string) {
    save(current.ids, current.magnets.map(m => m.id === id ? { ...m, name: name.trim() } : m));
  }

  return { blocks, magnets, move, attach, detach, rename };
}
