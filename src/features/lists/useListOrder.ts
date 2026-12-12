import { useEffect, useState } from "react";
import type { ContractList } from "./listModel";

function readOrder(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(ids) && ids.every(id => typeof id === "string")) return ids;
  } catch { /* Storage may be unavailable. */ }
  return [];
}

export function useListOrder(lists: ContractList[], workspaceId: string, userId: string, year: string) {
  const key = "lot-order:" + JSON.stringify([workspaceId, userId, year]);
  const [saved, setSaved] = useState(() => ({ key, ids: readOrder(key) }));

  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (!event.key || event.key === key) setSaved({ key, ids: readOrder(key) });
    }
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [key]);

  const order = saved.key === key ? saved.ids : readOrder(key);
  const rank = new Map(order.map((id, index) => [id, index]));
  const ordered = [...lists].sort((a, b) =>
    (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1)
    || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));

  function move(visible: ContractList[], from: string, to: string) {
    const visibleIds = visible.map(list => list.id);
    const start = visibleIds.indexOf(from);
    const end = visibleIds.indexOf(to);
    if (start < 0 || end < 0 || start === end) return;

    // Only replace visible slots, leaving other lots in place when a filter is active.
    const slots = new Set(visibleIds);
    visibleIds.splice(start, 1);
    visibleIds.splice(end, 0, from);
    let next = 0;
    const ids = ordered.map(list => slots.has(list.id) ? visibleIds[next++] : list.id);
    setSaved({ key, ids });
    try {
      localStorage.setItem(key, JSON.stringify(ids));
    } catch { /* Keep the order in memory if the browser blocks storage. */ }
  }

  return { ordered, move };
}
