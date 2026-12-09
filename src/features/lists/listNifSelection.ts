import type { Contract } from "../../data/types";
import { listNifKey } from "../../lib/listPendingNif";

type EligibleContract = Pick<Contract, "id" | "nif" | "applicantId"> & { createdAt?: string };

export function indexListContracts<T extends EligibleContract>(available: readonly T[],
  keyFor: (contract: T, nif: string) => string = (_, nif) => nif) {
  const latestByNif = new Map<string, { contract: T; timestamp: number }>();
  for (const contract of available) {
    const nif = listNifKey(contract.nif?.trim() || contract.applicantId || "");
    if (!nif) continue;
    const key = keyFor(contract, nif);
    const date = Date.parse(contract.createdAt ?? "");
    const timestamp = Number.isFinite(date) ? date : -Infinity;
    const latest = latestByNif.get(key);
    if (!latest || timestamp > latest.timestamp || (timestamp === latest.timestamp && contract.id < latest.contract.id)) {
      latestByNif.set(key, { contract, timestamp });
    }
  }

  return latestByNif;
}

export function matchListNifs(text: string, available: readonly EligibleContract[]) {
  const ids: string[] = [];
  const unmatched: string[] = [];
  const rows = text.split(/\r\n|\r|\n/).map(row => row.trim()).filter(Boolean);
  if (rows[0]?.toUpperCase() === "NIF") rows.shift();
  if (!rows.length) return { ids, unmatched };

  const latestByNif = indexListContracts(available);
  const seen = new Set<string>();
  for (const row of rows) {
    const nif = listNifKey(row);
    const key = nif ?? row;
    if (seen.has(key)) continue;
    seen.add(key);
    const match = nif ? latestByNif.get(nif) : undefined;
    if (match) ids.push(match.contract.id);
    else unmatched.push(row);
  }
  return { ids, unmatched };
}
