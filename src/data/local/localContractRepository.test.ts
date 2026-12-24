import { describe, it, expect, beforeEach } from "vitest";
import { LocalContractRepository } from "./localContractRepository";
import { LocalApplicantRepository } from "./localApplicantRepository";
import { ensureDefaultWorkspace, loadDb, saveDb, flushLocalDbWrites } from "./localDb";
import { replaceWorkspaceCache } from "./offlineStore";

beforeEach(() => {
  localStorage.clear();
});

describe("LocalContractRepository", () => {
  it("reads legacy partial prints as printed in cached records and pending edits", async () => {
    const db = loadDb();
    const at = "2026-10-01T00:00:00Z";
    const legacy = { id: "legacy", workspaceId: "workspace_default", status: "impression_partiel", createdAt: at, updatedAt: at };
    db.contracts.push(legacy as unknown as typeof db.contracts[number]);
    db.outbox.push(
      { id: "print", type: "contract.update", workspaceId: legacy.workspaceId, createdAt: at,
        payload: { contractIds: [legacy.id], status: legacy.status, previousStatus: "saisie" } },
      { id: "edit", type: "contract.update", workspaceId: legacy.workspaceId, createdAt: at,
        payload: { id: legacy.id, baseContract: legacy, position: "Analyste" } }
    );
    saveDb(db);
    await flushLocalDbWrites();
    const current = loadDb();
    expect(current.contracts.find(row => row.id === legacy.id)?.status).toBe("imprime");
    expect(current.outbox.find(item => item.id === "print")?.payload).toMatchObject({ status: "imprime", previousStatus: "saisie" });
    expect(current.outbox.find(item => item.id === "edit")?.payload).toMatchObject({ baseContract: { status: "imprime" } });
  });

  it("filters on pending institution edits and keeps linked or embedded tags in order", async () => {
    const workspaceId = "workspace_read";
    const at = "2026-10-01T00:00:00Z";
    const db = loadDb();
    const tags = ["one", "two", "gone"].map(id => ({
      id, name: id, workspaceId, color: "blue", createdAt: at, updatedAt: at,
      deletedAt: id === "gone" ? at : null
    }));
    db.tags.push(...tags);
    for (const id of ["linked", "embedded"]) {
      db.contracts.push({ id, workspaceId, applicantId: null, status: "saisie", gender: "Femme",
        firstName: "Nadia", lastName: "Joseph", address: "Delmas", position: "Analyste", assignment: "Ancien",
        salaryNumber: 30000, salaryText: "TRENTE MILLE", durationMonths: 12, createdAt: at, updatedAt: at, tags: [tags[0]] });
    }
    db.contractTags.push(...["two", "gone", "one"].map(tagId => ({ contractId: "linked", tagId, createdAt: at })),
      { contractId: "embedded", tagId: "gone", createdAt: at });
    db.outbox.push({ id: "rename", workspaceId, type: "reference.change", createdAt: at, payload: {
      scope: "institutions", patches: [{ id: "i", before: { label: "Ancien" }, after: { label: "Nouveau" } }]
    } });
    saveDb(db);
    await flushLocalDbWrites();

    const repo = new LocalContractRepository();
    const list = await repo.list({ workspaceId, assignments: ["Nouveau"], all: true });
    const selected = await repo.getByIds(["linked", "embedded"], workspaceId);
    expect(list.total).toBe(2);
    for (const rows of [list.items, selected]) {
      expect(rows.find(row => row.id === "linked")).toMatchObject({ assignment: "Nouveau", tags: [tags[1], tags[0]] });
      expect(rows.find(row => row.id === "embedded")).toMatchObject({ assignment: "Nouveau", tags: [tags[0]] });
    }
  });

  it("creates and lists contracts", async () => {
    const workspace = ensureDefaultWorkspace();
    const applicants = new LocalApplicantRepository();
    const contracts = new LocalContractRepository();

    const applicant = await applicants.upsert({
      workspaceId: workspace.id,
      gender: "Homme",
      firstName: "Jean",
      lastName: "Louis",
      nif: "",
      ninu: "",
      address: "Rue 1"
    });

    const created = await contracts.create({
      workspaceId: workspace.id,
      applicantId: applicant.id,
      status: "draft",
      gender: applicant.gender,
      firstName: applicant.firstName,
      lastName: applicant.lastName,
      nif: applicant.nif,
      ninu: applicant.ninu,
      address: applicant.address,
      position: "Technicien",
      assignment: "Maintenance",
      salaryNumber: 30000,
      salaryText: "trente mille",
      durationMonths: 12
    });

    const list = await contracts.list({ workspaceId: workspace.id, query: "Jean" });
    expect(list.total).toBe(1);
    expect(list.items[0].id).toBe(created.id);
    expect(created.salaryText).toBe("TRENTE MILLE");
    const updated = await contracts.update({ id: created.id, salaryNumber: 45000.25 });
    expect(updated.salaryText).toBe("QUARANTE CINQ MILLE ET VINGT CINQ CENTIMES");
    expect((await contracts.getById(created.id))?.salaryText).toBe(updated.salaryText);
    const stored = JSON.parse(localStorage.getItem("contribution_local_db")!);
    expect(stored.contracts.find((c: { id: string }) => c.id === created.id)).not.toHaveProperty("salaryText");
    expect(stored.outbox.find((q: { type: string }) => q.type === "contract.create").payload).not.toHaveProperty("salaryText");
    expect(updated.auditHistory?.entries.at(-1)?.changes.map(change => change.field)).toEqual(["salaryNumber"]);
  });

  it("filters contracts by status", async () => {
    const workspace = ensureDefaultWorkspace();
    const contracts = new LocalContractRepository();

    await contracts.create({
      workspaceId: workspace.id,
      applicantId: null,
      status: "saisie",
      gender: "Femme",
      firstName: "Nadine",
      lastName: "Pierre",
      nif: "",
      ninu: "",
      address: "Rue 1",
      position: "Analyste",
      assignment: "RH",
      salaryNumber: 30000,
      salaryText: "trente mille",
      durationMonths: 12
    });

    await contracts.create({
      workspaceId: workspace.id,
      applicantId: null,
      status: "imprime",
      gender: "Homme",
      firstName: "Jean",
      lastName: "Louis",
      nif: "",
      ninu: "",
      address: "Rue 2",
      position: "Technicien",
      assignment: "Maintenance",
      salaryNumber: 35000,
      salaryText: "trente-cinq mille",
      durationMonths: 12
    });

    const onlyPrinted = await contracts.list({
      workspaceId: workspace.id,
      status: "imprime"
    });

    expect(onlyPrinted.total).toBe(1);
    expect(onlyPrinted.items[0].status).toBe("imprime");
  });

  it("lists only soft-deleted contracts in the trash", async () => {
    const workspaceId = "workspace_contract_trash";
    const contracts = new LocalContractRepository();
    const deleted = await contracts.create({
      workspaceId,
      applicantId: null,
      status: "saisie",
      gender: "Femme",
      firstName: "Nadia",
      lastName: "Joseph",
      nif: "111-222-333-4",
      ninu: null,
      address: "Delmas",
      position: "Analyste",
      assignment: "RH",
      salaryNumber: 30000,
      salaryText: "trente mille",
      durationMonths: 12
    });
    await contracts.create({
      workspaceId,
      applicantId: null,
      status: "saisie",
      gender: "Homme",
      firstName: "Marc",
      lastName: "Pierre",
      nif: "555-666-777-8",
      ninu: null,
      address: "Pétion-Ville",
      position: "Technicien",
      assignment: "Informatique",
      salaryNumber: 35000,
      salaryText: "trente-cinq mille",
      durationMonths: 12
    });

    await contracts.softDelete(deleted.id, workspaceId);

    const active = await contracts.list({ workspaceId, all: true });
    const trash = await contracts.list({
      workspaceId,
      all: true,
      deletionState: "deleted"
    });

    expect(active.items.map((contract) => contract.id)).not.toContain(deleted.id);
    expect(trash.total).toBe(1);
    expect(trash.items[0].id).toBe(deleted.id);
    expect(trash.items[0].deletedAt).toBeTruthy();

    await expect(contracts.restore(deleted.id, "autre")).rejects.toThrow(/corbeille/);
    await contracts.restore(deleted.id, workspaceId);
    expect((await contracts.list({ workspaceId, deletionState: "deleted", all: true })).total).toBe(0);
    expect((await contracts.list({ workspaceId, all: true })).total).toBe(2);
    expect(await contracts.getById(deleted.id)).toMatchObject({
      id: deleted.id, status: deleted.status, position: deleted.position, deletedAt: null, createdAt: deleted.createdAt
    });
    expect((await contracts.getById(deleted.id))?.auditHistory?.entries.map(entry => entry.action)).toEqual(["deletion", "restoration"]);
    await expect(contracts.restore(deleted.id, workspaceId)).rejects.toThrow(/corbeille/);
    expect(loadDb().outbox.filter(item => item.type === "contract.restore")).toHaveLength(1);
  });

  it("searches contracts by name, NIF and NINU", async () => {
    const workspaceId = "workspace_contract_search";
    const contracts = new LocalContractRepository();

    await contracts.create({
      workspaceId,
      applicantId: null,
      status: "saisie",
      gender: "Femme",
      firstName: "Élodie",
      lastName: "Saint-Fleur",
      nif: "123-456-789-0",
      ninu: "9876543210",
      address: "Rue 1",
      position: "Analyste",
      assignment: "RH",
      salaryNumber: 30000,
      salaryText: "trente mille",
      durationMonths: 12
    });

    expect((await contracts.list({ workspaceId, query: "elodie" })).total).toBe(1);
    expect((await contracts.list({ workspaceId, query: "1234567890" })).total).toBe(1);
    expect((await contracts.list({ workspaceId, query: "987 654" })).total).toBe(1);
  });

  it("preserves pending local edits when a remote snapshot is downloaded", async () => {
    const workspaceId = "workspace_snapshot_test";
    const contracts = new LocalContractRepository();
    const local = await contracts.create({
      workspaceId,
      applicantId: null,
      status: "correction",
      gender: "Homme",
      firstName: "Samuel",
      lastName: "Joseph",
      nif: "123-123-123-1",
      ninu: null,
      address: "Tabarre",
      position: "Technicien local",
      assignment: "Maintenance",
      salaryNumber: 40000,
      salaryText: "quarante mille",
      durationMonths: 12
    });

    replaceWorkspaceCache(workspaceId, {
      applicants: [],
      dossiers: [],
      tags: [],
      contracts: [{ ...local, status: "saisie", position: "Version serveur" }]
    });

    const cached = await contracts.getById(local.id);
    expect(cached?.status).toBe("correction");
    expect(cached?.position).toBe("Technicien local");
  });
});
