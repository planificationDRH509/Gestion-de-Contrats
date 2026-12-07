import type { PositionSuggestion } from '../../data/local/suggestionsDb';
import { CONTRACT_DRAFT_IDS_2026, type ContractDraftId2026 } from '../../lib/contractDrafts2026';
import { normalizeSuggestionGrammarValue, stripSuggestionPrefix } from '../../lib/suggestionPrefixes';

export type SalaryGridEntry = {
  id: string;
  masculine: string;
  feminine: string;
  category: string;
  jobType: string;
  draftId?: ContractDraftId2026;
  salaries: number[];
  aliases: string[];
  source: string;
  sourceRows: number[];
  notes: string;
  active: boolean;
  version: number;
};
export const normalizeTitle = (value: string) => normalizeSuggestionGrammarValue(stripSuggestionPrefix(value, 'position').replace(/[-‐‑–]/g, ' ').replace(/\./g, ''))
  .replace(/\s+(iv|iii|ii|i)$/, (_, roman: string) => ` ${['i', 'ii', 'iii', 'iv'].indexOf(roman) + 1}`)
  .replace(/\s+(?:s|senior)\s*\(?([1-4])\)?$/, ' senior $1')
  .replace(/\s+(?:j|junior)\s*\(?([1-4])\)?$/, ' junior $1')
  .replace(/\s+\(([1-4])\)$/, ' $1');
export const contractTitleWithoutGrade = (title: string) => title.trim()
  .replace(/\s+S\.[1-4]$/i, ' Senior')
  .replace(/\s+J\.[1-4]$/i, ' Junior')
  .replace(/\s+(?:[1-4]|\([1-4]\))$/, '');
const supportTitle = /^(?:messager(?:e)?s?|gardien(?:ne)?s?|agent(?:e)?s? d'\s*entretien|brancardier(?:e)?s?|manutentionnaires?|agent(?:e)?s? de securite)(?: [1-4])?$/;
export function matchingEntries(entries: SalaryGridEntry[], title: string, includeInactive = false) {
  const key = normalizeTitle(title);
  return key ? entries.filter(e => (e.active || includeInactive) && [e.masculine, e.feminine, ...e.aliases].some(v => normalizeTitle(v) === key)) : [];
}

export function defaultSalaryDraftId(category: string, ...titles: string[]): ContractDraftId2026 {
  const isCabinet = [category, ...titles].some(title => /(?:^cabinet$|\b(?:de|du) cabinet\b)/.test(normalizeTitle(title)));
  if (isCabinet) return CONTRACT_DRAFT_IDS_2026.cabinet;
  return /^personnels? de soutien$/.test(normalizeTitle(category)) || titles.some(title => supportTitle.test(normalizeTitle(title)))
    ? CONTRACT_DRAFT_IDS_2026.support : CONTRACT_DRAFT_IDS_2026.other;
}

export function salaryDraftId(entry: SalaryGridEntry): ContractDraftId2026 {
  return entry.draftId ?? defaultDraftForEntry(entry);
}

function defaultDraftForEntry(entry: SalaryGridEntry): ContractDraftId2026 {
  return defaultSalaryDraftId(entry.category, entry.masculine, entry.feminine, ...entry.aliases);
}

export function draftIdForPosition(entries: SalaryGridEntry[], position: string, salary: number): ContractDraftId2026 {
  const key = normalizeTitle(position);
  const exact = matchingEntries(entries, position, true);
  const matches = exact.length || !key || /\s+[1-4]$/.test(key)
    ? exact
    : entries.filter(entry => [entry.masculine, entry.feminine, ...entry.aliases].some(title =>
      normalizeTitle(title).replace(/\s+[1-4]$/, '') === key
    ));
  const withSalary = matches.filter(entry => entry.salaries.some(amount =>
    Math.round(amount * 100) === Math.round(salary * 100)
  ));
  const candidates = withSalary.length ? withSalary : matches;
  const active = candidates.filter(entry => entry.active);
  const best = active.length ? active : candidates;
  const drafts = new Set(best.map(salaryDraftId));
  if (drafts.size === 1) return [...drafts][0];
  const defaults = new Set(best.map(defaultDraftForEntry));
  return defaults.size === 1 ? [...defaults][0] : defaultSalaryDraftId('', position);
}
export function genderedTitle(entries: SalaryGridEntry[], title: string, gender: string) {
  if (gender !== 'Femme' && gender !== 'Homme') return title;
  const entry = matchingEntries(entries, title)[0];
  return entry ? title.replace(title.trim(), () => gender === 'Femme' ? entry.feminine : entry.masculine) : title;
}
export function approvedSalaries(entries: SalaryGridEntry[], title: string) {
  const exact = matchingEntries(entries, title);
  let reference = exact;
  if (!reference.length) {
    const key = normalizeTitle(title)
      .replace(/^agents? administrarif/, 'commis administratif')
      .replace(/^agente?s? administrati(?:f|ve)s?/, 'commis administratif');
    const numbered = /\s+[1-4]$/.test(key);
    reference = entries.filter(entry => entry.active && [entry.masculine, entry.feminine, ...entry.aliases].some(value => {
      const candidate = normalizeTitle(value);
      return candidate === key || (!numbered && candidate.replace(/\s+[1-4]$/, '') === key);
    }));
    if (!reference.length) {
      const level = key.match(/\s+(senior|junior)(?: ([1-4]))?$/);
      if (level) {
        const base = key.slice(0, level.index);
        const baseTypes = [...new Set(matchingEntries(entries, base).map(entry => entry.jobType))];
        const jobType = /\btechnicien(?:ne)?\b|\btechnique\b/.test(base) ? 'Technique'
          : baseTypes.length === 1 ? baseTypes[0] : undefined;
        reference = entries.filter(entry => entry.active && (!jobType || entry.jobType === jobType) &&
          [entry.masculine, entry.feminine, ...entry.aliases].some(value => {
            const candidate = normalizeTitle(value).match(/\s+(senior|junior)(?: ([1-4]))?$/);
            return candidate?.[1] === level[1] && (!level[2] || candidate[2] === level[2]);
          }));
      }
    }
  }
  return [...new Set(reference.flatMap(e => e.salaries))].sort((a,b) => a-b);
}
export function salaryOutsideGrid(entries: SalaryGridEntry[], title: string, salary: number, approved?: number[]) {
  return Boolean(title.trim()) && Number.isFinite(salary) && salary > 0 &&
    !(approved ?? approvedSalaries(entries, title)).some(value => Math.round(value * 100) === Math.round(salary * 100));
}
export function gridPositions(entries: SalaryGridEntry[], gender = ''): PositionSuggestion[] {
  return entries.filter(e => e.active).map((e, order) => ({
    id: e.id, label: gender === 'Femme' ? e.feminine : e.masculine,
    labelFeminine: e.feminine, salaries: e.salaries, order
  }));
}
export function validateGridEntry(entry: SalaryGridEntry) {
  if (!entry.masculine.trim() || !entry.feminine.trim() || !entry.category.trim()) throw new Error('Renseignez les deux titres et le type de personnel.');
  if (entry.jobType !== 'Universitaire' && entry.jobType !== 'Technique') throw new Error('Choisissez un type de poste.');
  if (entry.draftId !== undefined && !Object.values(CONTRACT_DRAFT_IDS_2026).includes(entry.draftId)) {
    throw new Error('Choisissez un modèle de contrat.');
  }
  if (!entry.salaries.length || entry.salaries.some(s => !Number.isFinite(s) || s <= 0 || Math.abs(s * 100 - Math.round(s * 100)) > 0.00001)) throw new Error('Renseignez des salaires positifs, avec deux décimales au maximum.');
  return entry;
}
