import { ContractStatus, Dossier, DossierStatus } from "../data/types";

const DONE_CONTRACT_STATUSES = new Set<ContractStatus>([
  "final",
  "imprime",
  "signe",
  "transfere",
  "classe"
]);

export function normalizeDossierName(name: string) {
  return name.trim().replace(/\s+/g, " ");
}

export function normalizeOptionalText(value?: string | null) {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : null;
}

export function normalizeOptionalDate(value?: string | null) {
  const trimmed = (value ?? "").trim();
  if (!trimmed) {
    return null;
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

export function normalizeNonNegativeInteger(value?: number | null) {
  if (value === undefined || value === null || Number.isNaN(value)) {
    return 0;
  }
  return Math.max(0, Math.floor(value));
}

export function normalizeDossierStatus(value?: string | null): DossierStatus {
  return value === "classified" ? "classified" : "active";
}

export function isContractDone(status: ContractStatus) {
  return DONE_CONTRACT_STATUSES.has(status);
}

export const dossierColors = [
  ["#4059ce", "Indigo"], ["#087b71", "Émeraude"], ["#c9742f", "Ocre"],
  ["#8257cc", "Violet"], ["#3577ba", "Bleu"], ["#c55772", "Rose"]
] as const;

// Give legacy records a stable appearance without writing a default to storage.
export function getDossierColor(dossier: Dossier): string {
  if (dossier.color && /^#[a-f0-9]{6}$/i.test(dossier.color)) return dossier.color;
  return paletteColorForId(dossier.id);
}

export function paletteColorForId(id: string): string {
  let hash = 0;
  for (const c of id) hash = (31 * hash + c.charCodeAt(0)) >>> 0;
  return dossierColors[hash % dossierColors.length][0];
}

export function dossierTrail(index: ReadonlyMap<string, Dossier>, id: string) {
  const chain: Dossier[] = [];
  const seen = new Set<string>();
  const workspace = index.get(id)?.workspaceId;
  let current = index.get(id);
  while (current && current.workspaceId === workspace && !current.deletedAt && !seen.has(current.id)) {
    chain.push(current);
    seen.add(current.id);
    current = current.parentId ? index.get(current.parentId) : undefined;
  }
  return chain.reverse();
}

export function getDossierPath(dossiers: Dossier[], id: string): string {
  return dossierTrail(new Map(dossiers.map(d => [d.id, d])), id).map(d => d.name).join(" / ");
}

export function getDossierActivityDate(dossier: Pick<Dossier, "createdAt" | "updatedAt">) {
  const updatedTime = Date.parse(dossier.updatedAt);
  const createdTime = Date.parse(dossier.createdAt);
  const timestamp = Number.isFinite(updatedTime) ? updatedTime : createdTime;
  return Number.isFinite(timestamp) ? new Date(timestamp) : null;
}

export function getDossierProgressState(doneCount: number, targetCount: number) {
  const safeDone = normalizeNonNegativeInteger(doneCount);
  const safeTarget = normalizeNonNegativeInteger(targetCount);
  const ratio = safeTarget > 0 ? Math.min(1, safeDone / safeTarget) : 0;

  if (safeDone === 0 || safeTarget === 0) {
    return {
      ratio,
      color: "#E24C4B",
      tone: "empty" as const
    };
  }

  if (safeDone >= safeTarget) {
    return {
      ratio: 1,
      color: "#20915B",
      tone: "done" as const
    };
  }

  return {
    ratio,
    color: "#E0902D",
    tone: "in_progress" as const
  };
}
