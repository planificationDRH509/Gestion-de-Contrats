import { beforeEach, expect, it, vi } from "vitest";
import type { Contract } from "../../data/types";
import type { AuthUser } from "../auth/auth";
import type { Finding } from "./spelling";
import type { SalaryGridEntry } from "../salary-grid/salaryGrid";

vi.stubEnv("VITE_DATA_PROVIDER", "supabase");
const { prepareSpelling, applySpelling } = await import("./applySpelling");
const { readLocalSpelling } = await import("./localSpelling");
const { cacheSuggestions, getPositions, getInstitutions } = await import("../../data/local/suggestionsDb");
const { loadDb, saveDb } = await import("../../data/local/localDb");
const { cacheSalaryGrid, readSalaryGridCache } = await import("../salary-grid/salaryGridCache");

const user: AuthUser = { id: "admin", role: "admin", name: "Admin", username: "admin", workspaceId: "w", taskSessionToken: "test" };
const title = "Agent de Protocole II";
const position = { id: "job", label: title, labelFeminine: "Agente de protocole II", prefix: "comme", salaries: [30000, 42000], order: 1 };
const grade: SalaryGridEntry = { id: "grade", masculine: title, feminine: position.labelFeminine,
  category: "Personnel administratif", jobType: "Technique", showLevelInContract: true,
  salaries: [30000, 42000], aliases: ["Agent II"], source: "Test", sourceRows: [3], notes: "", active: true, version: 1 };
const institution = { id: "site", label: "Hopital Sainte-Marie", institutionType: "Hôpital", version: 3,
  commune: "Delmas", department: "Ouest", prefix: "à l’", addressKeywords: ["Delmas"], order: 2 };
const at = "2026-01-01T00:00:00Z";
const contract: Contract = { id: "a", applicantId: null, workspaceId: "w", status: "imprime", gender: "Homme",
  firstName: "Jean", lastName: "TEST", address: "Delmas", durationMonths: 6, salaryNumber: 30000, salaryText: "",
  position: title, assignment: institution.label, updatedAt: at, createdAt: at };
const onlyContracts = { contracts: true, references: false, grid: false };
const finding = async (kind: Finding["kind"]) => (await readLocalSpelling("w")).findings.find(row => row.kind === kind)!;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("contribution_auth", JSON.stringify(user));
  const db = loadDb();
  db.contracts = [contract, { ...contract, id: "b", status: "saisie" }];
  db.contractLists = [];
  db.outbox = [];
  saveDb(db);
  cacheSuggestions({ institutions: [institution], positions: [position] }, "w");
  cacheSalaryGrid([grade]);
});

it("ne modifie que les contrats sélectionnés et conserve les autres références", async () => {
  const db = loadDb();
  db.contracts.push({ ...contract, id: "c", status: "liste" });
  db.contractLists.push({ id: "lot", workspaceId: "w", sealedAt: at, createdAt: at, version: 1,
    visaNumber: null, durationMonths: 6, history: [], members: [{ ...contract, id: "c", nif: "1234567890" }] });
  saveDb(db);
  const [plan] = await prepareSpelling(user, [await finding("position")]);
  expect(plan).toMatchObject({ sealed: 1, printed: 1 });
  await applySpelling(user, [{ plan, selection: onlyContracts }]);
  const saved = loadDb();
  expect(saved.contracts.map(c => [c.position, c.status])).toEqual([
    ["Agent de protocole II", "imprime"], ["Agent de protocole II", "saisie"], [title, "liste"]
  ]);
  expect(saved.contracts[0].auditHistory?.entries[0].changes.map(c => c.field)).toContain("position");
  expect(saved.outbox).toHaveLength(2);
  expect(saved.outbox.every(item => item.type === "contract.update" &&
    !("salaryNumber" in item.payload) && !("status" in item.payload))).toBe(true);
  expect(getPositions("w")).toEqual([position]);
  expect(readSalaryGridCache()).toEqual([grade]);
  const [linked] = await prepareSpelling(user, [await finding("institution")]);
  expect(linked.referenceError).toContain("scellé");
});

it("corrige indépendamment les suggestions et la grille, sans changer les salaires ni le féminin", async () => {
  const [plan] = await prepareSpelling(user, [await finding("position")]);
  await applySpelling(user, [{ plan, selection: { contracts: false, references: true, grid: true } }]);
  expect(getPositions("w")).toEqual([{ ...position, label: "Agent de protocole II" }]);
  expect(readSalaryGridCache()).toEqual([{ ...grade, masculine: "Agent de protocole II", aliases: ["Agent II", title], version: 2 }]);
  const db = loadDb();
  expect(db.outbox.map(item => item.payload.scope)).toEqual(["positions", "salary"]);
  expect(db.contracts.every(row => row.position === title)).toBe(true);
  expect((await finding("position")).sources).toEqual([]);
});

it("protège les affectations liées et conserve les métadonnées du catalogue", async () => {
  const [plan] = await prepareSpelling(user, [await finding("institution")]);
  await expect(applySpelling(user, [{ plan, selection: { contracts: false, references: true, grid: false } }])).rejects.toThrow();
  expect(loadDb().outbox).toHaveLength(0);
  await applySpelling(user, [{ plan, selection: { ...onlyContracts, references: true } }]);
  expect(getInstitutions("w")).toEqual([{ ...institution, label: "Hôpital Sainte-Marie", version: 4 }]);
  expect(loadDb().contracts.every(row => row.assignment === "Hôpital Sainte-Marie")).toBe(true);
  expect(loadDb().outbox.map(item => item.type)).toEqual(["contract.update", "contract.update", "reference.change"]);
  expect(await finding("institution")).toBeUndefined();
});

it("refuse une sélection obsolète sans écriture partielle", async () => {
  const [plan] = await prepareSpelling(user, [await finding("position")]);
  const db = loadDb();
  db.contracts[1].position = "Autre fonction";
  saveDb(db);
  await expect(applySpelling(user, [{ plan, selection: { ...onlyContracts, grid: true } }])).rejects.toThrow("changé");
  expect(loadDb().contracts[0].position).toBe(title);
  expect(loadDb().outbox).toHaveLength(0);
});

it("ne permet pas à un agent de modifier les références partagées", async () => {
  const actor = { ...user, role: "agent" } as const;
  localStorage.setItem("contribution_auth", JSON.stringify(actor));
  const [plan] = await prepareSpelling(actor, [await finding("position")]);
  expect(plan.references).toHaveLength(0);
  expect(plan.grid).toHaveLength(0);
  await expect(applySpelling(actor, [{ plan, selection: { ...onlyContracts, grid: true } }])).rejects.toThrow("autorisée");
  expect(loadDb().outbox).toHaveLength(0);
});

it.each([["row", "correction"], ["selection", "imprime"]] as const)(
  "une proposition sur un seul contrat imprimé depuis %s conserve le comportement attendu", async (source, status) => {
    const db = loadDb();
    db.contracts = [contract];
    saveDb(db);
    const [plan] = await prepareSpelling(user, [await finding("position")], source);
    await applySpelling(user, [{ plan, selection: onlyContracts }]);
    expect(loadDb().contracts[0]).toMatchObject({ position: "Agent de protocole II", status });
  }
);

it("regroupe les deux champs en une seule opération et une seule entrée d’historique par contrat", async () => {
  const findings = [await finding("institution"), await finding("position")];
  const plans = await prepareSpelling(user, findings);
  expect(plans.map(plan => plan.finding)).toEqual(findings);
  await applySpelling(user, plans.map(plan => ({ plan, selection: onlyContracts })));

  const saved = loadDb();
  const corrected = { position: "Agent de protocole II", assignment: "Hôpital Sainte-Marie" };
  expect(saved.contracts.map(row => row.status)).toEqual(["imprime", "saisie"]);
  expect(saved.outbox).toHaveLength(2);
  for (const row of saved.contracts) {
    expect(row).toMatchObject({ ...corrected, salaryNumber: contract.salaryNumber });
    expect(row.auditHistory?.entries).toHaveLength(1);
    expect(row.auditHistory?.entries[0].changes.map(c => c.field)).not.toContain("status");
    expect(row.auditHistory?.entries[0].changes).toEqual(expect.arrayContaining([
      { field: "position", previousValue: title, newValue: corrected.position },
      { field: "assignment", previousValue: institution.label, newValue: corrected.assignment }
    ]));
    const operation = saved.outbox.find(item => item.payload.id === row.id);
    expect(operation?.payload).not.toHaveProperty("status");
    expect(operation).toMatchObject({
      type: "contract.update",
      payload: { ...corrected, baseContract: { id: row.id, position: title, assignment: institution.label } }
    });
  }
  expect(getPositions("w")).toEqual([position]);
  expect(getInstitutions("w")).toEqual([institution]);
  expect(readSalaryGridCache()).toEqual([grade]);
});

it("annule aussi la première correction si la seconde est devenue obsolète", async () => {
  const plans = await prepareSpelling(user, [await finding("position"), await finding("institution")]);
  const db = loadDb();
  db.contracts[1].assignment = "Autre institution";
  saveDb(db);
  const before = loadDb();
  await expect(applySpelling(user, plans.map(plan => ({
    plan, selection: { contracts: true, references: true, grid: plan.finding.kind === "position" }
  })))).rejects.toThrow("changé");
  expect(loadDb().contracts).toEqual(before.contracts);
  expect(loadDb().outbox).toHaveLength(0);
  expect(getPositions("w")).toEqual([position]);
  expect(getInstitutions("w")).toEqual([institution]);
  expect(readSalaryGridCache()).toEqual([grade]);
});

it("fusionne les corrections masculine et féminine de la même suggestion et de la même ligne de grille", async () => {
  const feminine = "Agente de Protocole II";
  const suggestion = { ...position, labelFeminine: feminine };
  const entry = { ...grade, feminine };
  cacheSuggestions({ positions: [suggestion] }, "w");
  cacheSalaryGrid([entry]);
  const findings = (await readLocalSpelling("w")).findings.filter(row => row.kind === "position");
  expect(findings.map(row => row.original).sort()).toEqual([title, feminine].sort());
  const plans = await prepareSpelling(user, findings);
  const before = loadDb().contracts;
  await applySpelling(user, plans.map(plan => ({
    plan, selection: { contracts: false, references: true, grid: true }
  })));
  const updated = { masculine: "Agent de protocole II", feminine: "Agente de protocole II" };
  expect(getPositions("w")).toEqual([{ ...suggestion, label: updated.masculine, labelFeminine: updated.feminine }]);
  const grid = readSalaryGridCache()!;
  expect(grid).toEqual([{ ...entry, ...updated, aliases: expect.any(Array), version: entry.version + 1 }]);
  expect([...grid[0].aliases].sort()).toEqual([...entry.aliases, title, feminine].sort());
  const saved = loadDb();
  expect(saved.contracts).toEqual(before);
  expect(saved.outbox.map(item => item.payload.scope).sort()).toEqual(["positions", "salary"]);
  for (const operation of saved.outbox) {
    const isGrid = operation.payload.scope === "salary";
    const original = isGrid ? entry : suggestion;
    expect(operation.payload.patches).toEqual([{
      id: original.id, before: original, after: isGrid ? grid[0] : getPositions("w")[0]
    }]);
  }
});

it("refuse deux suggestions distinctes qui aboutiraient au même libellé", async () => {
  const positions = ["Techncien", "Techincien"].map((label, i) => ({
    id: "job-" + i, label, salaries: [30000 + i * 1000], order: i
  }));
  cacheSuggestions({ positions }, "w");
  cacheSalaryGrid([]);
  const db = loadDb();
  db.contracts = Array.from({ length: 4 }, (_, i) => ({ ...contract, id: "c" + i, position: "Technicien" }));
  saveDb(db);
  const findings = (await readLocalSpelling("w")).findings.filter(row => row.kind === "position");
  expect(findings.map(row => row.proposed)).toEqual(["Technicien", "Technicien"]);
  for (const row of findings) {
    const [single] = await prepareSpelling(user, [row]);
    expect(single.referenceError).toBeFalsy();
    expect(single.references).toHaveLength(1);
  }
  const plans = await prepareSpelling(user, findings);
  await expect(applySpelling(user, plans.map(plan => ({
    plan, selection: { contracts: false, references: true, grid: false }
  })))).rejects.toThrow();
  expect(getPositions("w")).toEqual(positions);
  expect(loadDb().outbox).toHaveLength(0);
});
