import type { Contract } from "../../data/types";
import { getContractFiscalYear } from "../../lib/contractFiscalYear";
import { listNifKey } from "../../lib/listPendingNif";
import type { ContractList } from "./listModel";

type EligibleContract = Pick<Contract, "id" | "nif" | "applicantId"> & { createdAt?: string };

function contractNif(contract: EligibleContract) {
  return listNifKey(contract.nif?.trim() || contract.applicantId || "");
}

export function indexListContracts<T extends EligibleContract>(available: readonly T[],
  keyFor: (contract: T, nif: string) => string = (_, nif) => nif) {
  const latestByNif = new Map<string, { contract: T; timestamp: number }>();
  for (const contract of available) {
    const nif = contractNif(contract);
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

export function indexListCandidates(contracts: readonly Contract[], lists: readonly ContractList[]) {
  const assigned = new Map<string, ContractList>();
  for (const list of lists) {
    for (const member of list.members) assigned.set(member.id, list);
  }
  const byNif = new Map<string, Contract[]>();
  for (const contract of contracts) {
    const nif = contractNif(contract);
    if (!nif) continue;
    const matches = byNif.get(nif);
    if (matches) matches.push(contract);
    else byNif.set(nif, [contract]);
  }

  function availableFor(year: string, duration: number) {
    return contracts.filter(c => c.durationMonths === duration && !assigned.has(c.id) && getContractFiscalYear(c) === year);
  }

  function checkNif(nif: string, year: string, duration: number): { reason: string; contract?: Contract } {
    const matches = byNif.get(nif);
    if (!matches) return { reason: "Aucun contrat trouvé pour ce NIF" };
    const inYear = matches.filter(c => getContractFiscalYear(c) === year);
    if (!inYear.length) return { reason: `Aucun contrat pour l’exercice ${year}` };
    const compatible = inYear.filter(c => c.durationMonths === duration);
    if (!compatible.length) {
      const durations = [...new Set(inYear.map(c => c.durationMonths))].sort((a, b) => a - b);
      return { reason: `Durée incompatible (${durations.join(" ou ")} mois au lieu de ${duration} mois)` };
    }
    const free = compatible.filter(c => !assigned.has(c.id));
    const candidates = free.length ? free : compatible;
    const contract = candidates.length === 1 ? candidates[0] : indexListContracts(candidates).get(nif)!.contract;
    const lot = assigned.get(contract.id);
    if (!lot) return { contract, reason: "Contrat disponible, ajout à confirmer" };
    const reference = lot.visaNumber ? `visa ${lot.visaNumber}` : `réf. ${lot.id.slice(0, 8)}`;
    return { reason: `Contrat déjà dans un autre lot (${reference})` };
  }

  return { availableFor, checkNif };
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
