import { mergeComments } from "../../lib/comments";
import { editTime, latestEditAt, localEditWins } from "../latestEdit";
export class OfflineConflict extends Error {
  constructor(public fields: string[], public remote: Record<string, unknown>, message?: string) {
    super(message ?? `Conflit sur ${fields.join(", ")} : choisissez les valeurs à conserver.`);
  }
}

// PostgreSQL rejects a non-increasing record clock. Advance it only AFTER
// deciding which fields can be merged against the version we just read.
export function mergedEditTime(modifiedAt: string, remote: Parameters<typeof latestEditAt>[0]) {
  if (localEditWins(modifiedAt, remote)) return modifiedAt;
  return new Date(editTime(latestEditAt(remote)) + 1).toISOString();
}

/** Compare each field with the reviewed base. Only overlapping edits need a tie-break. */
export function mergeOfflinePatch<T extends object>(
  local: Partial<T>, base: T | undefined, remote: T, fields: readonly (keyof T)[], modifiedAt?: string
): Partial<T> {
  const changes: Partial<T> = {};
  const older = modifiedAt && !localEditWins(modifiedAt, remote);
  if (older && (!base || ("deletedAt" in remote && remote.deletedAt))) return {};
  for (const field of fields) {
    if (local[field] === undefined) continue;
    const empty = field === "documentAlerts" || field === "identifierAlerts" ? [] : null;
    const before = JSON.stringify(base?.[field] ?? empty);
    const next = JSON.stringify(local[field] ?? empty);
    const current = JSON.stringify(remote[field] ?? empty);
    if (base && next === before || next === current) continue;
    if (base && modifiedAt && current !== before && (field === "commentaire" || field === "comment")) {
      const merged = mergeComments(String(base[field] ?? ""), String(local[field] ?? ""), String(remote[field] ?? ""), !older);
      if (merged !== (remote[field] ?? null)) changes[field] = merged as T[keyof T];
      continue;
    }
    if (older && current !== before) continue;
    // Legacy callers without an edit clock retain the explicit conflict path.
    if (!modifiedAt && (!base || current !== before)) {
      throw new OfflineConflict([String(field)], remote as Record<string, unknown>);
    }
    changes[field] = local[field];
  }

  return changes;
}

export const contractEditFields = ["status", "position", "assignment", "salaryNumber",
  "durationMonths", "dossierId", "applicantId", "nif", "documentAlerts", "identifierAlerts", "commentaire", "createdAt", "annee_fiscale"] as const;
export const dossierEditFields = ["name", "status", "isEphemeral", "priority", "contractTargetCount", "color",
  "comment", "deadlineDate", "focalPoint", "roadmapSheetNumber", "defaultDurationMonths"] as const;
