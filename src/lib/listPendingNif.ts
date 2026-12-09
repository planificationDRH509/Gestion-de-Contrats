/** Keep leading zeroes, including the nine-digit format present in older contracts. */
export function listNifKey(value: string): string | null {
  if (!/^[0-9 .\u00a0\u202f-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, "");
  return /^\d{9,10}$/.test(digits) ? digits : null;
}

export function pendingNifChanges(pending?: string[], resolved?: string) {
  const values = pending ?? [];
  if (!Array.isArray(values) || [...values, ...(resolved === undefined ? [] : [resolved])].some(
    value => typeof value !== "string" || !/^\d{9,10}$/.test(value)
  )) throw new Error("NIF en attente invalide.");
  return Array.from(new Set(values));
}

export function updatePendingNifs(current: string[], added: string[], resolved: string | undefined, memberNifs: (string | null | undefined)[]) {
  const members = new Set(memberNifs.map(value => listNifKey(value ?? "")));
  return Array.from(new Set([...current, ...added])).filter(nif => nif !== resolved && !members.has(nif)).sort();
}

export function checkPendingDecision(current: string[], resolved: string | undefined, ids: string[], action: string) {
  if (resolved !== undefined && (action !== "assign" || ids.length > 1 || !current.includes(resolved))) {
    throw new Error("Cette attente a changé. Actualisez le lot.");
  }
}
