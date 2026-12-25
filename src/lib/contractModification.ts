type Edit = { action: string; changes: { field: string }[] };

type ContractDates = {
  createdAt: string;
  updatedAt: string;
  modifiedAt?: string | null;
  auditHistory?: {
    initialModifiedAt?: string;
    entries: (Edit & { at: string })[];
  };
};

// "assignment" is the workplace printed on the contract and remains a content edit.
function isIgnoredField(field: string) {
  return /^(status|comment(?:aire)?s?|(?:dossier|folder|lot|list|tag|postit|file|fichier|attachment|roadmap)(?:s|ids?)?)$/i.test(
    (field ?? "").replace(/[_-]/g, "")
  );
}

export function isIgnoredContractChange({ action, changes }: Edit) {
  // An automatic status change can accompany a correction to the contract.
  return changes?.length ? changes.every(change => isIgnoredField(change.field)) : isIgnoredField(action);
}

/** Keep the sync clock independent of the date used for the contract list. */
export function contractModificationTime(contract: ContractDates): number {
  let latest = Date.parse(contract.auditHistory?.initialModifiedAt ?? "");
  let hasIgnoredChange = false;
  for (const entry of contract.auditHistory?.entries ?? []) {
    if (isIgnoredContractChange(entry)) {
      hasIgnoredChange = true;
      continue;
    }
    const time = Date.parse(entry.at);
    if (Number.isFinite(time) && (!Number.isFinite(latest) || time > latest)) latest = time;
  }
  if (Number.isFinite(latest)) return latest;
  if (!hasIgnoredChange) {
    // Older records may have a modification date but no detailed history.
    const modified = Date.parse(contract.modifiedAt ?? "");
    if (Number.isFinite(modified)) return modified;
    const updated = Date.parse(contract.updatedAt);
    if (Number.isFinite(updated)) return updated;
  }
  return Date.parse(contract.createdAt);
}

// Read each history just once, before slicing pages.
export function sortByContractModification<T extends ContractDates & { id: string }>(contracts: T[]): T[] {
  return contracts.map(contract => ({ contract, time: contractModificationTime(contract) || 0 }))
    .sort((a, b) => b.time - a.time || a.contract.id.localeCompare(b.contract.id))
    .map(item => item.contract);
}
