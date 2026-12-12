import { overlayReferences, referenceWorkspace } from './referenceOverlay';
/**
 * Suggestions database for auto-completion in contract forms.
 * Stores addresses, positions (with default salaries), and institutions (per address area).
 */
import { sqliteApiRequest } from "./sqliteApiClient";
import { CENTRAL_OFFICE, normalizeInstitution } from "../../lib/institutions";
import { getDataProvider } from "../dataProvider";

const SUGGESTIONS_KEY = "contribution_suggestions_db";

export type AddressSuggestion = {
  id: string;
  label: string;
  prefix?: string | null;
  labelFeminine?: string | null;
  order: number;
};

export type PositionSuggestion = {
  id: string;
  label: string;
  prefix?: string | null;
  labelFeminine?: string | null;
  salaries: number[];
  order: number;
};

export type { InstitutionSuggestion } from '../../lib/institutions';
import type { InstitutionSuggestion } from '../../lib/institutions';

export type SuggestionsDb = {
  addresses: AddressSuggestion[];
  positions: PositionSuggestion[];
  institutions: InstitutionSuggestion[];
};

let _genId = 0;
function sugId(): string {
  _genId++;
  return `sug_${Date.now()}_${_genId}_${Math.random().toString(36).slice(2, 7)}`;
}

function seedSuggestions(): SuggestionsDb {
  return {
    addresses: [
      { id: sugId(), label: "Port-au-Prince", order: 0 },
      { id: sugId(), label: "Delmas", order: 1 },
      { id: sugId(), label: "Pétion-Ville", order: 2 },
      { id: sugId(), label: "Tabarre", order: 3 },
      { id: sugId(), label: "Croix-des-Bouquets", order: 4 },
      { id: sugId(), label: "Carrefour", order: 5 },
      { id: sugId(), label: "Kenscoff", order: 6 },
      { id: sugId(), label: "Gressier", order: 7 },
      { id: sugId(), label: "Léogâne", order: 8 },
      { id: sugId(), label: "Jacmel", order: 9 },
      { id: sugId(), label: "Les Cayes", order: 10 },
      { id: sugId(), label: "Cap-Haïtien", order: 11 },
      { id: sugId(), label: "Gonaïves", order: 12 },
      { id: sugId(), label: "Saint-Marc", order: 13 },
      { id: sugId(), label: "Jérémie", order: 14 },
      { id: sugId(), label: "Hinche", order: 15 },
    ],
    positions: [
      { id: sugId(), label: "Agent de Liaison", salaries: [25000], order: 0 },
      { id: sugId(), label: "Intendant", salaries: [35000], order: 1 },
      { id: sugId(), label: "Auxiliaire-Infirmière", salaries: [30000], order: 2 },
      { id: sugId(), label: "Infirmière de Ligne", salaries: [45000], order: 3 },
      { id: sugId(), label: "Aide-Infirmière", salaries: [25000], order: 4 },
      { id: sugId(), label: "Médecin", salaries: [75000], order: 5 },
      { id: sugId(), label: "Technicien de Laboratoire", salaries: [40000], order: 6 },
      { id: sugId(), label: "Pharmacien", salaries: [60000], order: 7 },
      { id: sugId(), label: "Sage-Femme", salaries: [45000], order: 8 },
      { id: sugId(), label: "Assistante Administrative", salaries: [30000], order: 9 },
      { id: sugId(), label: "Agent de Sécurité", salaries: [20000], order: 10 },
      { id: sugId(), label: "Chauffeur", salaries: [25000], order: 11 },
      { id: sugId(), label: "Ménagère", salaries: [18000], order: 12 },
      { id: sugId(), label: "Cuisinier(ère)", salaries: [20000], order: 13 },
    ],
    institutions: [
      { id: sugId(), label: "Hôpital de l'Université d'État d'Haïti (HUEH)", addressKeywords: ["port-au-prince"], order: 0 },
      { id: sugId(), label: "Sanatorium", addressKeywords: ["port-au-prince"], order: 1 },
      { id: sugId(), label: "Centre de Santé de Delmas 33", addressKeywords: ["delmas"], order: 2 },
      { id: sugId(), label: "Centre de Santé de Delmas 75", addressKeywords: ["delmas"], order: 3 },
      { id: sugId(), label: "Hôpital de la Communauté Haïtienne", addressKeywords: ["pétion-ville", "petion-ville"], order: 4 },
      { id: sugId(), label: "Centre de Santé de Tabarre", addressKeywords: ["tabarre"], order: 5 },
      { id: sugId(), label: "Hôpital Universitaire de la Paix", addressKeywords: ["delmas"], order: 6 },
      { id: sugId(), label: "Centre de Santé de Croix-des-Bouquets", addressKeywords: ["croix-des-bouquets"], order: 7 },
      { id: sugId(), label: "Hôpital Sainte-Catherine Labouré", addressKeywords: ["carrefour"], order: 8 },
      { id: sugId(), label: "Centre Hospitalier de Kenscoff", addressKeywords: ["kenscoff"], order: 9 },
      { id: sugId(), label: "Hôpital Immaculée Conception (Les Cayes)", addressKeywords: ["les cayes", "cayes"], order: 10 },
      { id: sugId(), label: "Hôpital Justinien (Cap-Haïtien)", addressKeywords: ["cap-haïtien", "cap-haitien", "cap haïtien"], order: 11 },
      { id: sugId(), label: "Hôpital La Providence (Gonaïves)", addressKeywords: ["gonaïves", "gonaives"], order: 12 },
      { id: sugId(), label: "Maternité Isaïe Jeanty", addressKeywords: ["port-au-prince"], order: 13 },
      { id: sugId(), label: "Direction Générale", addressKeywords: [], order: 14 },
      { id: sugId(), label: "Direction Départementale", addressKeywords: [], order: 15 },
    ],
  };
}

const remoteSuggestions = () => (import.meta.env.VITE_DATA_PROVIDER ?? 'local') === 'supabase';
const scopedKey = (scope: keyof SuggestionsDb, workspaceId: string) => `${SUGGESTIONS_KEY}:${workspaceId}:${scope}`;
function migrateLegacySuggestions(workspaceId: string) {
  const ownerKey = `${SUGGESTIONS_KEY}:legacy-owner`;
  if (localStorage.getItem(ownerKey) !== null) return;
  const raw = localStorage.getItem(SUGGESTIONS_KEY);
  if (!raw) return;
  let old: Partial<SuggestionsDb>;
  try { old = JSON.parse(raw); } catch { return; }
  if (!old || typeof old !== 'object') return;
  // Keep the old copy intact; only the workspace active at upgrade inherits it.
  for (const scope of ['addresses', 'positions', 'institutions'] as const) {
    if (Array.isArray(old[scope]) && localStorage.getItem(scopedKey(scope, workspaceId)) === null) {
      localStorage.setItem(scopedKey(scope, workspaceId), JSON.stringify(old[scope]));
    }
  }
  localStorage.setItem(ownerKey, workspaceId);
}
export function hasCachedSuggestions(scope: keyof SuggestionsDb, workspaceId: string) {
  migrateLegacySuggestions(workspaceId);
  return localStorage.getItem(scopedKey(scope, workspaceId)) !== null;
}
export function loadSuggestions(workspaceId = referenceWorkspace()): SuggestionsDb {
  if (remoteSuggestions()) {
    migrateLegacySuggestions(workspaceId);
    const read = (scope: keyof SuggestionsDb) => {
      try { const value = JSON.parse(localStorage.getItem(scopedKey(scope, workspaceId)) ?? '[]'); return Array.isArray(value) ? value : []; }
      catch { return []; }
    };
    return { addresses: read('addresses'), positions: read('positions'), institutions: read('institutions') };
  }
  const raw = localStorage.getItem(SUGGESTIONS_KEY);
  if (!raw) {
    const seeded = seedSuggestions();
    localStorage.setItem(SUGGESTIONS_KEY, JSON.stringify(seeded));
    return seeded;
  }
  try {
    const parsed = JSON.parse(raw) as SuggestionsDb;
    return {
      addresses: Array.isArray(parsed.addresses) ? parsed.addresses : [],
      positions: Array.isArray(parsed.positions) ? parsed.positions : [],
      institutions: Array.isArray(parsed.institutions) ? parsed.institutions : [],
    };
  } catch {
    const seeded = seedSuggestions();
    localStorage.setItem(SUGGESTIONS_KEY, JSON.stringify(seeded));
    return seeded;
  }
}

export function saveSuggestions(db: SuggestionsDb) {
  if (remoteSuggestions()) { cacheSuggestions(db); return; }
  localStorage.setItem(SUGGESTIONS_KEY, JSON.stringify(db));

  try {
    const raw = localStorage.getItem("contribution_auth");
    const parsed = raw ? JSON.parse(raw) : null;
    const workspaceId = parsed?.workspaceId || "workspace_default";
    // Fire and forget push to server
    sqliteApiRequest("/autocompletion/sync", {
      method: "POST",
      body: { workspaceId, data: db }
    }).catch(err => console.error("Failed to sync autocompletion", err));
  } catch (e) {
    console.error(e);
  }
}

export function cacheSuggestions(partial: Partial<SuggestionsDb>, workspaceId = referenceWorkspace()) {
  if (remoteSuggestions()) {
    for (const scope of ['addresses', 'positions', 'institutions'] as const) {
      if (partial[scope]) localStorage.setItem(scopedKey(scope, workspaceId), JSON.stringify(partial[scope]));
    }
    return;
  }
  const current = loadSuggestions();
  localStorage.setItem(
    SUGGESTIONS_KEY,
    JSON.stringify({
      addresses: partial.addresses ?? current.addresses,
      positions: partial.positions ?? current.positions,
      institutions: partial.institutions ?? current.institutions
    })
  );
}

export async function syncSuggestionsFromServer(workspaceId: string) {
  try {
    const data = await sqliteApiRequest<SuggestionsDb>(`/autocompletion?workspaceId=${workspaceId}`);
    if (data && data.addresses) {
      localStorage.setItem(SUGGESTIONS_KEY, JSON.stringify(data));
      // Triggers custom event if needed for components to re-fetch
      window.dispatchEvent(new Event("contribution_suggestions_updated"));
    }
  } catch (err) {
    console.error("Failed to load suggestions from server", err);
  }
}

// ─── Address CRUD ──────────────────────────────────────────────
export function getAddresses(workspaceId = referenceWorkspace()): AddressSuggestion[] {
  return overlayReferences('addresses', loadSuggestions(workspaceId).addresses, workspaceId).slice().sort((a, b) => a.order - b.order);
}

export function addAddress(label: string): AddressSuggestion {
  const db = loadSuggestions();
  const maxOrder = db.addresses.reduce((m, a) => Math.max(m, a.order), -1);
  const entry: AddressSuggestion = { id: sugId(), label, order: maxOrder + 1 };
  db.addresses.push(entry);
  saveSuggestions(db);
  return entry;
}

export function updateAddress(id: string, label: string, prefix?: string | null, labelFeminine?: string | null) {
  const db = loadSuggestions();
  const idx = db.addresses.findIndex((a) => a.id === id);
  if (idx >= 0) {
    db.addresses[idx].label = label;
    db.addresses[idx].prefix = prefix ?? null;
    db.addresses[idx].labelFeminine = labelFeminine ?? null;
    saveSuggestions(db);
  }
}

export function deleteAddress(id: string) {
  const db = loadSuggestions();
  db.addresses = db.addresses.filter((a) => a.id !== id);
  saveSuggestions(db);
}

// ─── Position CRUD ──────────────────────────────────────────────
export function getPositions(workspaceId = referenceWorkspace()): PositionSuggestion[] {
  return overlayReferences('positions', loadSuggestions(workspaceId).positions, workspaceId).slice().sort((a, b) => a.order - b.order);
}

export function addPosition(label: string, salaries: number[]): PositionSuggestion {
  const db = loadSuggestions();
  const maxOrder = db.positions.reduce((m, p) => Math.max(m, p.order), -1);
  const entry: PositionSuggestion = { id: sugId(), label, salaries, order: maxOrder + 1 };
  db.positions.push(entry);
  saveSuggestions(db);
  return entry;
}

export function updatePosition(
  id: string,
  label: string,
  salaries: number[],
  prefix?: string | null,
  labelFeminine?: string | null
) {
  const db = loadSuggestions();
  const idx = db.positions.findIndex((p) => p.id === id);
  if (idx >= 0) {
    db.positions[idx].label = label;
    db.positions[idx].salaries = salaries;
    db.positions[idx].prefix = prefix ?? null;
    db.positions[idx].labelFeminine = labelFeminine ?? null;
    saveSuggestions(db);
  }
}

export function deletePosition(id: string) {
  const db = loadSuggestions();
  db.positions = db.positions.filter((p) => p.id !== id);
  saveSuggestions(db);
}

// ─── Institution CRUD ──────────────────────────────────────────────
export function getInstitutions(workspaceId = referenceWorkspace()): InstitutionSuggestion[] {
  return overlayReferences('institutions', loadSuggestions(workspaceId).institutions, workspaceId).slice().sort((a, b) => a.order - b.order);
}

export function addInstitution(
  label: string,
  addressKeywords: string[],
  department?: string | null,
  commune?: string | null
): InstitutionSuggestion {
  const db = loadSuggestions();
  const maxOrder = db.institutions.reduce((m, i) => Math.max(m, i.order), -1);
  const entry: InstitutionSuggestion = {
    id: sugId(),
    label,
    department: department?.trim() || null,
    commune: commune?.trim() || null,
    addressKeywords,
    order: maxOrder + 1
  };
  db.institutions.push(entry);
  saveSuggestions(db);
  return entry;
}

export function updateInstitution(
  id: string,
  label: string,
  addressKeywords: string[],
  prefix?: string | null,
  labelFeminine?: string | null,
  department?: string | null,
  commune?: string | null
) {
  const db = loadSuggestions();
  const idx = db.institutions.findIndex((i) => i.id === id);
  if (idx >= 0) {
    db.institutions[idx].label = label;
    db.institutions[idx].addressKeywords = addressKeywords;
    db.institutions[idx].prefix = prefix ?? null;
    db.institutions[idx].labelFeminine = labelFeminine ?? null;
    db.institutions[idx].department = department?.trim() || null;
    db.institutions[idx].commune = commune?.trim() || null;
    saveSuggestions(db);
  }
}

export function deleteInstitution(id: string) {
  const db = loadSuggestions();
  db.institutions = db.institutions.filter((i) => i.id !== id);
  saveSuggestions(db);
}

// ─── Last Choice Persistence ───────────────────────────────────

type LastChoiceCategory = "address" | "position" | "positionSalary" | "assignment" | "durationMonths";

export function saveLastChoice(category: LastChoiceCategory, value: string) {
  if (!value) return;
  localStorage.setItem(`contribution_last_${category}`, value);
}

export function getLastChoice(category: LastChoiceCategory): string | null {
  return localStorage.getItem(`contribution_last_${category}`);
}

export function getPinnedChoices(category: string): string[] {
  try {
    const raw = localStorage.getItem(`contribution_pinned_${category}`);
    if (raw) return JSON.parse(raw);
  } catch {}
  return [];
}

export function getRecentChoices(category: string): string[] {
  try {
    const raw = localStorage.getItem(`contribution_recent_${category}`);
    if (raw) return JSON.parse(raw);
  } catch {}
  return [];
}

export function recordRecentChoice(category: string, id: string) {
  if (!id) return;
  const current = getRecentChoices(category).filter((itemId) => itemId !== id);
  localStorage.setItem(`contribution_recent_${category}`, JSON.stringify([id, ...current].slice(0, 8)));
  window.dispatchEvent(new Event("contribution_recent_updated"));
}

export function togglePinnedChoice(category: string, id: string) {
  const current = getPinnedChoices(category);
  if (current.includes(id)) {
    localStorage.setItem(`contribution_pinned_${category}`, JSON.stringify(current.filter(i => i !== id)));
  } else {
    localStorage.setItem(`contribution_pinned_${category}`, JSON.stringify([...current, id]));
  }
  // Dispatch event so AutocompleteField can react
  window.dispatchEvent(new Event("contribution_pinned_updated"));
}

// ─── Utilities ──────────────────────────────────────────────────

function normalize(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function normalizeLocation(str: string): string {
  return normalize(str)
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const NORMALIZED_HAITI_DEPARTMENTS = [
  "grand anse",
  "nord ouest",
  "nord est",
  "sud est",
  "artibonite",
  "nippes",
  "centre",
  "ouest",
  "nord",
  "sud"
];

function locationTermMatches(address: string, rawTerm: string): boolean {
  const term = normalizeLocation(rawTerm);
  if (!term || Math.min(address.length, term.length) < 4) return false;

  const paddedAddress = ` ${address} `;
  const paddedTerm = ` ${term} `;
  return paddedAddress.includes(paddedTerm) || paddedTerm.includes(paddedAddress);
}

/**
 * Return a small autocomplete ranking bonus when an institution is linked to
 * the applicant's address. Punctuation, accents and hyphenation are ignored so
 * values such as "Pétion Ville" and "petion-ville" still match.
 */
export function getInstitutionAddressRankingBoost(
  institution: Pick<InstitutionSuggestion, "addressKeywords" | "department" | "commune" | "institutionType">,
  addressValue: string
): number {
  if (institution.institutionType === CENTRAL_OFFICE) return 0;
  const address = normalizeLocation(addressValue);
  if (!address) return 0;

  const paddedAddress = ` ${address} `;
  const detectedDepartment = NORMALIZED_HAITI_DEPARTMENTS.find((department) =>
    paddedAddress.includes(` ${department} `)
  );
  const department = institution.department ? normalizeLocation(institution.department) : "";
  const matchesDepartment = Boolean(department) && (
    detectedDepartment
      ? department === detectedDepartment
      : locationTermMatches(address, department)
  );
  const otherLocationTerms = [institution.commune, ...(institution.addressKeywords ?? [])];
  const matchesAddress = matchesDepartment || otherLocationTerms.some((rawTerm) =>
    Boolean(rawTerm) && locationTermMatches(address, rawTerm as string)
  );

  // Deliberately lower than the bonuses for pinned, typed-prefix and recent
  // choices in AutocompleteField: the address should guide, not dictate.
  return matchesAddress ? 40 : 0;
}

/** Build the location shown below an institution in autocomplete menus. */
export function formatInstitutionLocation(
  institution: Partial<Pick<InstitutionSuggestion, "label" | "department" | "commune" | "institutionType">>
): string | undefined {
  if (institution.institutionType === CENTRAL_OFFICE) {
    return normalizeInstitution(institution.label ?? "") === normalizeInstitution(CENTRAL_OFFICE) ? undefined : CENTRAL_OFFICE;
  }
  const parts = [institution.commune?.trim(), institution.department?.trim()].filter(
    (part): part is string => Boolean(part)
  );
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

// ─── Smart Queries ──────────────────────────────────────────────

/** Filter addresses matching a partial input */
export function filterAddresses(query: string): AddressSuggestion[] {
  const q = normalize(query);
  if (!q) return getAddresses();
  return getAddresses().filter((a) =>
    normalize(a.label).includes(q)
  );
}

/** Filter positions matching a partial input */
export function filterPositions(query: string): PositionSuggestion[] {
  const q = normalize(query);
  if (!q) return getPositions();
  return getPositions().filter((p) =>
    normalize(p.label).includes(q)
  );
}

/** Get institutions that match the current address (smart matching) */
export function filterInstitutions(addressValue: string, query: string): InstitutionSuggestion[] {
  const q = normalize(query);
  const all = getInstitutions();
  const relevant = all
    .map((institution, index) => ({
      institution,
      index,
      addressBoost: getInstitutionAddressRankingBoost(institution, addressValue)
    }))
    .sort((a, b) => b.addressBoost - a.addressBoost || a.index - b.index)
    .map(({ institution }) => institution);
  
  // Then filter by search query
  if (q) {
    return relevant.filter((inst) =>
      normalize(inst.label).includes(q)
    );
  }
  
  return relevant;
}

/** Learn addresses and institutions only; salary references require explicit grid edits. */
export async function learnSuggestions(address?: string, _position?: string, assignment?: string, _salaryNumber: number = 0) {
  const provider = import.meta.env.VITE_DATA_PROVIDER ?? "local";
  
  try {
    const raw = localStorage.getItem("contribution_auth");
    const parsed = raw ? JSON.parse(raw) : null;
    const workspaceId = parsed?.workspaceId || "workspace_default";

    if (provider === "supabase") {
      const repo = getDataProvider().suggestions;
      if (address) {
        const items = await repo.getAddresses(workspaceId);
        if (!items.some(i => i.label.toLowerCase() === address.trim().toLowerCase())) {
          await repo.addAddress(workspaceId, address.trim());
        }
      }
      if (assignment) {
        const items = await repo.getInstitutions(workspaceId);
        if (!items.some(i => normalizeInstitution(i.label) === normalizeInstitution(assignment))) {
          await repo.addInstitution(workspaceId, assignment.trim(), address ? [address] : []);
        }
      }
      return;
    }
  } catch (e) {
    console.error("Failed to learn suggestions in Supabase mode", e);
    if (provider === "supabase") return;
  }

  // Fallback to local logic
  let db = loadSuggestions();
  let changed = false;

  if (address) {
    const nAddr = normalize(address);
    if (!db.addresses.some((a) => normalize(a.label) === nAddr)) {
      const maxOrder = db.addresses.reduce((m, a) => Math.max(m, a.order), -1);
      db.addresses.push({ id: sugId(), label: address.trim(), order: maxOrder + 1 });
      changed = true;
    }
  }
  if (assignment) {
    const nAssig = normalizeInstitution(assignment);
    if (!db.institutions.some((i) => normalizeInstitution(i.label) === nAssig)) {
      const maxOrder = db.institutions.reduce((m, i) => Math.max(m, i.order), -1);
      const kw = address ? [normalize(address)] : [];
      db.institutions.push({ id: sugId(), label: assignment.trim(), addressKeywords: kw, order: maxOrder + 1 });
      changed = true;
    }
  }

  if (changed) {
    saveSuggestions(db);
  }
}
