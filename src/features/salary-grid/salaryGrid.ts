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
  showLevelInContract?: boolean;
  salaries: number[];
  aliases: string[];
  source: string;
  sourceRows: number[];
  notes: string;
  active: boolean;
  version: number;
};
const salaryLevels = ['I', 'II', 'III', 'IV'] as const;
export type SalaryLevel = typeof salaryLevels[number];

export function salaryTitleGrade(title: string): { base: string; level: SalaryLevel } | undefined {
  const value = title.trim();
  // The catalogue uses both “Senior 2” and “S.2”. A bare acronym such as “SI” is a title.
  const match = /\s+(?:(senior|junior|[sj])\.?\s*)?(?:([1-4])|\(([1-4])\))$/i.exec(value)
    ?? /\s+(?:(senior|junior|[sj])(?:\.\s*|\s+))?(?:(iv|iii|ii|i)|\((iv|iii|ii|i)\))$/i.exec(value);
  if (!match) return undefined;
  const token = match[2] ?? match[3];
  const level = salaryLevels[Number(token) - 1] ?? salaryLevels.find(item => item === token.toUpperCase());
  if (!level) return undefined;
  const qualifier = match[1] ? (/^s/i.test(match[1]) ? ' Senior' : ' Junior') : '';
  return { base: value.slice(0, match.index) + qualifier, level };
}

export function salaryEntryGrade(entry: Pick<SalaryGridEntry, 'masculine' | 'feminine'>) {
  const masculine = salaryTitleGrade(entry.masculine);
  const feminine = salaryTitleGrade(entry.feminine);
  if (!masculine || masculine.level !== feminine?.level) return undefined;
  return { masculine: masculine.base, feminine: feminine.base, level: masculine.level };
}

export function salaryGroupKey(entry: SalaryGridEntry, grade = salaryEntryGrade(entry)) {
  return grade
    ? JSON.stringify([entry.category, entry.jobType, normalizeTitle(grade.masculine), normalizeTitle(grade.feminine)])
    : entry.id;
}

// The same catalogue titles are compared for every contract. Only cache the
// string transformation, never a grid match, salary or active status.
const normalizedTitles = new Map<string, string>();
export function normalizeTitle(value: string) {
  const cached = normalizedTitles.get(value);
  if (cached !== undefined) return cached;
  const title = normalizeSuggestionGrammarValue(stripSuggestionPrefix(value, 'position').replace(/[-‐‑–]/g, ' ')).replace(/\.+$/, '');
  const grade = salaryTitleGrade(title);
  const normalized = grade ? `${grade.base.toLowerCase()} ${salaryLevels.indexOf(grade.level) + 1}` : title;
  const result = normalized.replace(/\./g, '');
  if (normalizedTitles.size >= 2048) normalizedTitles.clear();
  normalizedTitles.set(value, result);
  return result;
}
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

function positionCandidates(entries: SalaryGridEntry[], position: string) {
  const key = normalizeTitle(position);
  const exact = matchingEntries(entries, position, true);
  if (exact.length || !key || /\s+[1-4]$/.test(key)) return { matches: exact, exact: true };
  const matches = entries.filter(entry => [entry.masculine, entry.feminine, ...entry.aliases].some(title =>
    normalizeTitle(title).replace(/\s+[1-4]$/, '') === key
  ));
  return { matches, exact: false };
}

function salaryMatches(matches: SalaryGridEntry[], salary: number) {
  return matches.filter(entry => entry.salaries.some(amount =>
    Math.round(amount * 100) === Math.round(salary * 100)
  ));
}

/** Only offer levels from the same grid group, including for older titles without a level. */
export function salaryGroupForPosition(entries: SalaryGridEntry[], position: string, salary: number) {
  const active = entries.filter(entry => entry.active);
  const { matches } = positionCandidates(active, position);
  const priced = salaryMatches(matches, salary);
  const groups = new Set((priced.length ? priced : matches).map(entry => salaryGroupKey(entry)));
  if (groups.size !== 1) return [];
  return active.filter(entry => groups.has(salaryGroupKey(entry)));
}

function bestSalaryMatches(matches: SalaryGridEntry[], salary: number) {
  const withSalary = salaryMatches(matches, salary);
  const candidates = withSalary.length ? withSalary : matches;
  const active = candidates.filter(entry => entry.active);
  return active.length ? active : candidates;
}

export function draftIdForPosition(entries: SalaryGridEntry[], position: string, salary: number): ContractDraftId2026 {
  const { matches } = positionCandidates(entries, position);
  const best = bestSalaryMatches(matches, salary);
  const drafts = new Set(best.map(salaryDraftId));
  if (drafts.size === 1) return [...drafts][0];
  const defaults = new Set(best.map(defaultDraftForEntry));
  return defaults.size === 1 ? [...defaults][0] : defaultSalaryDraftId('', position);
}

export function contractGridTitle(entries: SalaryGridEntry[], position: string, gender: string, salary: number):
  { label: string; level?: SalaryLevel } | undefined {
  const { matches, exact } = positionCandidates(entries, position);
  // An old contract can carry the family name alone. Only a unique salary match can supply its level.
  const best = exact ? bestSalaryMatches(matches, salary) : salaryMatches(matches, salary);
  const entry = best.length === 1 ? best[0] : undefined;
  const grade = entry?.showLevelInContract && salaryEntryGrade(entry);
  if (grade) {
    const base = gender === 'Femme' ? grade.feminine : gender === 'Homme' ? grade.masculine : undefined;
    if (base) return { label: `${stripSuggestionPrefix(base, 'position')} ${grade.level}`, level: grade.level };
  }
  if (!exact || !matches.length) return undefined;
  const fallback = matches.find(item => item.active);
  const label = (gender === 'Femme' ? fallback?.feminine : gender === 'Homme' ? fallback?.masculine : undefined) ?? position;
  const title = stripSuggestionPrefix(label, 'position');
  const parsed = salaryTitleGrade(title);
  if (!fallback && !parsed) return undefined;
  return { label: parsed?.base ?? contractTitleWithoutGrade(title) };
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
