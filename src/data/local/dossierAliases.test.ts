import { beforeEach, expect, it } from "vitest";
import { LocalContractRepository } from "./localContractRepository";
import { LocalDossierRepository } from "./localDossierRepository";
import { getPendingOutbox, replaceLocalDossierId } from "./offlineStore";
import { queueOutbox, setOutboxError } from "./localOutbox";
import type { CreateContractInput } from "../types";

const input: CreateContractInput = { workspaceId: "w", applicantId: "123-456-789-0", nif: "123-456-789-0",
  gender: "Homme", firstName: "Jean", lastName: "Louis", address: "Delmas", status: "saisie", position: "Agent", assignment: "Centre",
  salaryNumber: 30000, salaryText: "TRENTE MILLE", durationMonths: 12, annee_fiscale: "2026-2027" };
beforeEach(() => localStorage.clear());

it("resolves successive folder aliases for new contracts, edits and assignments", async () => {
  const dossiers = new LocalDossierRepository(), contracts = new LocalContractRepository();
  const local = await dossiers.create({ workspaceId: "w", name: "Import" });
  replaceLocalDossierId("w", local.id, { ...local, id: "intermediate" });
  replaceLocalDossierId("w", "intermediate", { ...local, id: "server" });
  const contract = await contracts.create({ ...input, dossierId: local.id });
  expect(contract.dossierId).toBe("server");
  await contracts.update({ id: contract.id, dossierId: "intermediate" });
  await contracts.assignToDossier("w", [contract.id], local.id);
  expect(getPendingOutbox().filter(item => item.type.startsWith("contract.")).map(item => item.payload.dossierId)).toEqual(["server", "server", "server"]);
});

it("resolves queued and later folder edits without losing the contract's pending error", async () => {
  const dossiers = new LocalDossierRepository(), contracts = new LocalContractRepository();
  const local = await dossiers.create({ workspaceId: "w", name: "Import" });
  const contract = await contracts.create({ ...input, dossierId: local.id });
  const queued = getPendingOutbox().find(item => item.type === "contract.create")!;
  setOutboxError(queued.id, "Dossier inaccessible");
  await dossiers.update({ id: local.id, workspaceId: "w", comment: "Avant" });
  replaceLocalDossierId("w", local.id, { ...local, id: "server" });
  expect(getPendingOutbox().find(item => item.id === queued.id)).toMatchObject({ lastError: "Dossier inaccessible", payload: { dossierId: "server" } });
  expect(getPendingOutbox().find(item => item.type === "dossier.update")?.payload).toMatchObject({ id: "server", comment: "Avant", baseDossier: { id: "server" } });
  expect(await dossiers.update({ id: local.id, workspaceId: "w", comment: "Après" })).toMatchObject({ id: "server", comment: "Après" });
  await dossiers.delete(local.id, "w");
  expect(getPendingOutbox().find(item => item.type === "dossier.delete")?.payload.id).toBe("server");
  expect((await contracts.getById(contract.id))?.dossierId).toBeNull();
});

it("never resolves an alias into another workspace", async () => {
  const local = await new LocalDossierRepository().create({ workspaceId: "w", name: "Import" });
  expect(() => replaceLocalDossierId("w", local.id, { ...local, workspaceId: "other", id: "server" })).toThrow("Dossier inaccessible");
  replaceLocalDossierId("w", local.id, { ...local, id: "server" });
  const other = await new LocalContractRepository().create({ ...input, workspaceId: "other", dossierId: local.id });
  expect(other.dossierId).toBe(local.id);
  queueOutbox("other", "dossier.delete", { id: local.id });
  expect(getPendingOutbox().find(item => item.workspaceId === "other" && item.type === "dossier.delete")?.payload.id).toBe(local.id);
});

it("keeps parent IDs consistent on reconciliation across local and queued subfolder records", async () => {
  const folders = new LocalDossierRepository();
  const parent = await folders.create({workspaceId:"w",name:"Parent"});
  const child = await folders.create({workspaceId:"w",name:"Enfant",parentId:parent.id,color:"#4059ce"});
  await folders.update({id:child.id,workspaceId:"w",color:"#087b71"});
  replaceLocalDossierId("w",parent.id,{...parent,id:"remote"});
  expect(await folders.getById(child.id)).toMatchObject({parentId:"remote",color:"#087b71"});
  expect(getPendingOutbox().find(op=>op.payload.id===child.id && op.type==="dossier.create")?.payload.parentId).toBe("remote");
  expect(getPendingOutbox().find(op=>op.type==="dossier.update")?.payload.baseDossier).toMatchObject({parentId:"remote"});
  expect((await folders.create({workspaceId:"w",name:"Autre",parentId:parent.id})).parentId).toBe("remote");
});

it("does not reassign old records or detach their contracts when adding or protecting a branch", async () => {
  const folders = new LocalDossierRepository();
  const contracts = new LocalContractRepository();
  const parent = await folders.create({workspaceId:"w",name:"Administration"});
  const original = await contracts.create({...input,dossierId:parent.id});
  const before = await contracts.getById(original.id);
  const oldFolder = await folders.getById(parent.id);
  const child = await folders.create({workspaceId:"w",name:"Service",parentId:parent.id});
  await folders.create({workspaceId:"w",name:"Section",parentId:child.id});
  await expect(folders.delete(parent.id,"w")).rejects.toThrow(/sous-dossiers/);
  await expect(folders.delete(child.id,"w")).rejects.toThrow(/sous-dossiers/);
  await expect(folders.update({id:parent.id,workspaceId:"w",parentId:child.id})).rejects.toThrow(/parent/);
  await expect(folders.create({workspaceId:"other",name:"Invalid",parentId:child.id})).rejects.toThrow(/parent/);
  await expect(folders.create({workspaceId:"w",name:"Service"})).rejects.toThrow(/existe/);
  expect(await folders.getById(parent.id)).toEqual(oldFolder);
  expect(await contracts.getById(original.id)).toEqual(before);
  expect(getPendingOutbox().some(op=>op.type==="dossier.delete")).toBe(false);
});
