export function getFiscalYearForDate(date: Date): string {
  const startYear = date.getMonth() >= 9 ? date.getFullYear() : date.getFullYear() - 1;
  return `${startYear}-${startYear + 1}`;
}

export function parseFiscalYear(fiscalYear?: string | null): {
  startYear: number;
  endYear: number;
} | null {
  const match = /^(\d{4})-(\d{4})$/.exec(fiscalYear?.trim() ?? "");
  if (!match) return null;

  const startYear = Number(match[1]);
  const endYear = Number(match[2]);
  return endYear === startYear + 1 ? { startYear, endYear } : null;
}

export function getContractFiscalYear(contract: { createdAt: string; annee_fiscale?: string | null }): string {
  const stored = contract.annee_fiscale?.trim();
  if (stored && parseFiscalYear(stored)) return stored;
  const created = new Date(contract.createdAt || "");
  return getFiscalYearForDate(Number.isNaN(created.getTime()) ? new Date() : created);
}
