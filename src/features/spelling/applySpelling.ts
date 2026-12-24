import { applyContractUpdate } from "../../data/local/localContractRepository";
import { flushLocalDbWrites, loadDb, saveDb, selectDb } from "../../data/local/localDb";
import { notifyOutboxQueued } from "../../data/local/localOutbox";
import { institutionAssignmentProjector, type ReferencePatch } from "../../data/local/referenceOverlay";
import { appendReferenceChange } from "../../data/local/referenceQueue";
import { sqliteApiRequest } from "../../data/local/sqliteApiClient";
import { SqliteContractRepository } from "../../data/local/sqliteContractRepository";
import { cacheSuggestions, getInstitutions, getPositions, type SuggestionsDb } from "../../data/local/suggestionsDb";
import type { Contract } from "../../data/types";
import { normalizeInstitution, validateInstitution } from "../../lib/institutions";
import type { AuthUser } from "../auth/auth";
import { hasPermission } from "../auth/permissions";
import type { ContractList } from "../lists/listModel";
import { validateGridEntry, type SalaryGridEntry } from "../salary-grid/salaryGrid";
import { cacheSalaryGrid, readSalaryGridCache } from "../salary-grid/salaryGridCache";
import type { Finding } from "./spelling";

const remote = (import.meta.env.VITE_DATA_PROVIDER ?? "local") === "supabase";
const changed = "Les données ont changé. Rouvrez la proposition.";
export type SpellingSelection = { contracts: boolean; references: boolean; grid: boolean };
export type SpellingPlan = Awaited<ReturnType<typeof prepareSpelling>>[number];
export type SpellingCorrection = { plan: SpellingPlan; selection: SpellingSelection };
type GridPatch = { id: string; before: SalaryGridEntry; after: SalaryGridEntry };

function contractTargets(workspaceId: string, findings: Finding[], rows: Contract[], lists: ContractList[]) {
  const targets = findings.map(() => ({
    contracts: [] as { id: string; updatedAt: string; printed: boolean }[],
    sealed: 0, unverified: 0, printed: 0, archived: false
  }));
  const index = { position: new Map<string, typeof targets[number]>(), institution: new Map<string, typeof targets[number]>() };
  findings.forEach(({ kind, original }, i) => {
    if (index[kind].has(original)) throw new Error("Correction en double.");
    index[kind].set(original, targets[i]);
  });
  const memberships = new Map<string, boolean>();
  for (const list of lists) {
    if (list.workspaceId !== workspaceId) continue;
    for (const member of list.members) memberships.set(member.id, !!list.sealedAt);
  }
  const project = remote && index.institution.size ? institutionAssignmentProjector(workspaceId) : null;
  for (const row of rows) {
    if (row.workspaceId !== workspaceId) continue;
    const contract = project ? project(row) : row;
    for (const target of [index.position.get(contract.position?.normalize("NFC")),
      index.institution.get(contract.assignment?.normalize("NFC"))]) {
      if (!target) continue;
      if (contract.deletedAt) { target.archived = true; continue; }
      if (memberships.get(contract.id)) { target.sealed++; continue; }
      if (contract.status === "liste" && !memberships.has(contract.id)) { target.unverified++; continue; }
      const printed = contract.status === "imprime";
      if (printed) target.printed++;
      target.contracts.push({ id: contract.id, updatedAt: contract.updatedAt, printed });
    }
  }
  return targets;
}

async function readTargets(workspaceId: string, findings: Finding[]) {
  if (remote) {
    return {
      targets: selectDb(db => contractTargets(workspaceId, findings, db.contracts, db.contractLists)),
      positions: getPositions(workspaceId), institutions: getInstitutions(workspaceId)
    };
  }
  const scope = "?workspaceId=" + encodeURIComponent(workspaceId);
  const [rows, lists, suggestions] = await Promise.all([
    new SqliteContractRepository().list({ workspaceId, all: true }),
    sqliteApiRequest<ContractList[]>("/lists" + scope),
    sqliteApiRequest<SuggestionsDb>("/autocompletion" + scope)
  ]);
  return { targets: contractTargets(workspaceId, findings, rows.items, lists), ...suggestions };
}

// Resolve the entire selection against the same snapshot, matching labels exactly.
export async function prepareSpelling(user: AuthUser, findings: Finding[], source: "row" | "selection" = "row") {
  const { workspaceId } = user;
  const { targets, positions, institutions } = await readTargets(workspaceId, findings);
  // Keep the batch mode even if the user deselects some targets in the dialog.
  const bulk = source === "selection" || findings.length > 1 || targets.some(target => target.contracts.length > 1);
  const plans = findings.map((finding, i) => ({
    workspaceId, actorId: user.id, finding, bulk, ...targets[i],
    references: [] as ReferencePatch[], grid: [] as GridPatch[], referenceError: "",
    linked: remote && finding.kind === "institution" && targets[i].contracts.length > 0
  }));
  if (!hasPermission(user.role, "settings.manage")) return plans;

  const titles = new Map(plans.filter(p => p.finding.kind === "position").map(p => [p.finding.original, p]));
  const sites = new Map(plans.filter(p => p.finding.kind === "institution").map(p => [p.finding.original, p]));
  function matchingTitles(first: string, second?: string | null) {
    return new Set([titles.get(first.normalize("NFC")), second ? titles.get(second.normalize("NFC")) : undefined]);
  }
  for (const before of positions) {
    for (const plan of matchingTitles(before.label, before.labelFeminine)) {
      if (!plan) continue;
      const { original, proposed } = plan.finding;
      const after = { ...before };
      if (before.label.normalize("NFC") === original) after.label = proposed;
      if (before.labelFeminine?.normalize("NFC") === original) after.labelFeminine = proposed;
      if (positions.some(row => row.id !== before.id && row.label.normalize("NFC") === after.label)) {
        plan.referenceError = "Cette fonction existe déjà dans les suggestions.";
      }
      plan.references.push({ id: before.id, before, after });
    }
  }
  for (const before of titles.size ? readSalaryGridCache() ?? [] : []) {
    for (const plan of matchingTitles(before.masculine, before.feminine)) {
      if (!plan) continue;
      const { original, proposed } = plan.finding;
      const after = { ...before, version: (before.version ?? 0) + 1,
        aliases: [...new Set([...before.aliases, original])] };
      if (before.masculine.normalize("NFC") === original) after.masculine = proposed;
      if (before.feminine.normalize("NFC") === original) after.feminine = proposed;
      plan.grid.push({ id: before.id, before, after });
    }
  }
  for (const before of institutions) {
    const plan = sites.get(before.label.normalize("NFC"));
    if (!plan) continue;
    const after = { ...before, label: plan.finding.proposed, version: (before.version ?? 0) + 1 };
    plan.references.push({ id: before.id, before, after });
    // The institution RPC propagates renames to all matching assignments.
    if (remote && plan.unverified) {
      plan.referenceError = "Lot à vérifier avant de renommer cette institution.";
    } else if (remote && (plan.archived || plan.sealed)) {
      plan.referenceError = "Catalogue lié à un contrat en corbeille ou en lot scellé.";
    } else if (institutions.some(row => row.id !== before.id &&
        normalizeInstitution(row.label) === normalizeInstitution(after.label))) {
      plan.referenceError = "Cette institution existe déjà dans le catalogue.";
    } else if (remote) {
      try { validateInstitution(after, institutions); }
      catch (error) { plan.referenceError = (error as Error).message; }
    }
  }
  return plans;
}

// A masculine and a feminine correction can refer to the very same entry.
// Fold both into a single version update and keep the original amounts.
function mergeReferences(corrections: SpellingCorrection[]) {
  const positions = new Map<string, ReferencePatch>();
  const institutions = new Map<string, ReferencePatch>();
  const grid = new Map<string, GridPatch>();
  for (const { plan, selection } of corrections) {
    if (selection.references) {
      const entries = plan.finding.kind === "position" ? positions : institutions;
      for (const patch of plan.references) {
        const previous = entries.get(patch.id);
        if (!previous) entries.set(patch.id, patch);
        else {
          const after = { ...previous.after };
          for (const key of ["label", "labelFeminine"]) {
            if (patch.after?.[key] !== patch.before?.[key]) after[key] = patch.after?.[key];
          }
          entries.set(patch.id, { ...patch, after });
        }
      }
    }
    if (selection.grid) {
      for (const patch of plan.grid) {
        const previous = grid.get(patch.id);
        if (!previous) grid.set(patch.id, patch);
        else {
          const after = { ...previous.after, aliases: [...new Set([...previous.after.aliases, ...patch.after.aliases])] };
          for (const key of ["masculine", "feminine"] as const) {
            if (patch.after[key] !== patch.before[key]) after[key] = patch.after[key];
          }
          grid.set(patch.id, { ...patch, after });
        }
      }
    }
  }
  for (const entries of [positions, institutions]) {
    const labels = new Set<string>();
    for (const patch of entries.values()) {
      const label = String(patch.after?.label);
      const key = entries === institutions ? normalizeInstitution(label) : label.normalize("NFC");
      if (labels.has(key)) throw new Error("Plusieurs corrections créeraient le même libellé dans le catalogue.");
      labels.add(key);
    }
  }
  for (const patch of grid.values()) validateGridEntry(patch.after);
  return { positions, institutions, grid };
}

export async function applySpelling(user: AuthUser, corrections: SpellingCorrection[]) {
  const { workspaceId } = user;
  if (!corrections.length) throw new Error(changed);
  for (const { plan, selection } of corrections) {
    if (plan.workspaceId !== workspaceId || plan.actorId !== user.id ||
        (selection.contracts && !hasPermission(user.role, "contracts.edit")) ||
        ((selection.references || selection.grid) && !hasPermission(user.role, "settings.manage"))) {
      throw new Error("Modification non autorisée.");
    }
  }
  const bulk = corrections.length > 1 || corrections[0].plan.bulk;
  const current = await prepareSpelling(user, corrections.map(({ plan }) => plan.finding), bulk ? "selection" : "row");
  const actor = JSON.parse(localStorage.getItem("contribution_auth") ?? "null") as AuthUser | null;
  if (actor?.id !== user.id || actor.workspaceId !== workspaceId || actor.role !== user.role) {
    throw new Error("Session utilisateur indisponible.");
  }

  // Validate every selected scope before staging any writes.
  const changes = current.map((plan, index) => {
    const { plan: preview, selection } = corrections[index];
    if (!Object.values(selection).some(Boolean)) throw new Error(changed);
    for (const scope of ["contracts", "references", "grid"] as const) {
      if (selection[scope] && (!plan[scope].length || JSON.stringify(plan[scope]) !== JSON.stringify(preview[scope]))) {
        throw new Error(changed);
      }
    }
    if (selection.references && plan.referenceError) throw new Error(plan.referenceError);
    if (selection.references && plan.linked && !selection.contracts) throw new Error(changed);
    const { kind, original, proposed } = plan.finding;
    const field = kind === "position" ? "position" : "assignment";
    return { field, original, proposed,
      contracts: selection.contracts ? plan.contracts.map(({ id, updatedAt }) => ({ id, updatedAt })) : [],
      referenceIds: selection.references ? plan.references.map(row => row.id) : [] };
  });
  const { positions, institutions, grid } = mergeReferences(corrections);

  if (remote) {
    // A job and an assignment on the same contract share one audit entry
    // and synchronization operation.
    type Target = { updatedAt: string; position?: Finding; assignment?: Finding };
    const targets = new Map<string, Target>();
    const renamed = new Set([...institutions.values()].map(patch => patch.before?.label));
    for (const { plan, selection } of corrections) {
      if (!selection.contracts) continue;
      const field = plan.finding.kind === "position" ? "position" : "assignment";
      if (field === "assignment" && renamed.has(plan.finding.proposed)) {
        throw new Error("Une affectation proposée serait renommée par une autre correction du catalogue.");
      }
      for (const { id, updatedAt } of plan.contracts) {
        const target: Target = targets.get(id) ?? { updatedAt };
        if (target[field] || target.updatedAt !== updatedAt) throw new Error(changed);
        target[field] = plan.finding;
        targets.set(id, target);
      }
    }
    const db = loadDb();
    const project = institutionAssignmentProjector(workspaceId);
    for (const row of db.contracts) {
      const target = targets.get(row.id);
      if (!target || row.workspaceId !== workspaceId) continue;
      const previous = project(row);
      if (row.deletedAt || row.updatedAt !== target.updatedAt) throw new Error(changed);
      const patch: { position?: string; assignment?: string } = {};
      for (const field of ["position", "assignment"] as const) {
        const finding = target[field];
        if (!finding) continue;
        if (previous[field].normalize("NFC") !== finding.original) throw new Error(changed);
        patch[field] = finding.proposed;
      }
      applyContractUpdate(db, { id: row.id, workspaceId, ...patch }, undefined, previous,
        bulk ? "bulk-spelling" : "edit");
      targets.delete(row.id);
    }
    if (targets.size) throw new Error(changed);
    for (const patch of positions.values()) appendReferenceChange(db, workspaceId, { scope: "positions", patches: [patch] });
    for (const patch of institutions.values()) appendReferenceChange(db, workspaceId, { scope: "institutions", patches: [patch] });
    for (const patch of grid.values()) appendReferenceChange(db, workspaceId, { scope: "salary", patches: [patch] });
    saveDb(db);
    notifyOutboxQueued();
    await flushLocalDbWrites();
  } else {
    const records = changes.filter(row => row.contracts.length || row.referenceIds.length);
    if (records.length) {
      await sqliteApiRequest("/spelling", { method: "POST", body: { workspaceId, bulk, corrections: records } });
    }
    if (grid.size) {
      const entries = readSalaryGridCache() ?? [];
      cacheSalaryGrid(entries.map(entry => {
        const patch = grid.get(entry.id);
        if (patch && patch.before.version !== entry.version) throw new Error(changed);
        return patch?.after ?? entry;
      }));
    }
    if (positions.size || institutions.size) {
      const suggestions = await sqliteApiRequest<SuggestionsDb>("/autocompletion?workspaceId=" + encodeURIComponent(workspaceId));
      cacheSuggestions({ positions: suggestions.positions, institutions: suggestions.institutions }, workspaceId);
    }
  }
}
