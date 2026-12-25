import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dossier } from "../../data/types";
import { DossierPicker } from "./DossierPicker";
import { DossierSelectOptions } from "./DossierSelectOptions";

const mocks = vi.hoisted(() => ({
  move: vi.fn(), done: vi.fn(), close: vi.fn(), create: vi.fn(), read: vi.fn(), target: vi.fn(), can: vi.fn()
}));
vi.mock("../../data/dataProvider", () => ({ getDataProvider: () => ({ dossiers: { getById: mocks.target } }) }));
vi.mock("../auth/auth", () => ({ useAuth: () => ({ user: { id: "u", workspaceId: "w" }, can: mocks.can }) }));
vi.mock("./dossierFavorites", () => ({ useDossierFavorites: () => ({ favorites: new Set(["child"]) }) }));
vi.mock("./dossiersApi", () => ({
  useDossiersList: () => ({ data: folders }),
  useCreateDossier: () => ({ mutateAsync: mocks.create }),
  useUpdateDossier: () => ({})
}));
vi.mock("../contracts/contractsApi", () => ({
  useContractsByIds: () => ({ data: rows, refetch: mocks.read }),
  useAssignContractsToDossier: () => ({ mutateAsync: mocks.move })
}));

const base: Dossier = {
  id: "root", name: "Ouest", workspaceId: "w", status: "active", priority: "normal",
  isEphemeral: false, contractTargetCount: 0, createdAt: "2020-01-01", updatedAt: "2020-01-01"
};
const folders: Dossier[] = [
  base,
  { ...base, id: "child", parentId: "root", name: "Santé" },
  { ...base, id: "other", name: "Autre", status: "classified" }
];
const rows = [
  { id: "c1", workspaceId: "w", dossierId: "root" },
  { id: "c2", workspaceId: "w", dossierId: "child" },
  { id: "c3", workspaceId: "w", dossierId: null }
];
const props = { workspaceId: "w", contractIds: rows.map(c => c.id), onAssigned: mocks.done, onClose: mocks.close };
beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  mocks.read.mockResolvedValue({ data: rows });
  mocks.can.mockReturnValue(true);
  mocks.target.mockImplementation(async id => ({ ...base, id }));
  mocks.move.mockImplementation(async input => input.contractIds.length);
  mocks.create.mockResolvedValue({ ...base, id: "new" });
});
afterEach(cleanup);

describe("Dossier selection", () => {
  it("lists each path once and keeps legacy folders available regardless of age", () => {
    render(<select><DossierSelectOptions dossiers={folders} /></select>);
    expect(within(screen.getByRole("group", { name: "Favoris" })).getByRole("option")).toHaveTextContent("Ouest / Santé");
    expect(within(screen.getByRole("group", { name: "En cours" })).getByRole("option")).toHaveTextContent("Ouest");
    expect(within(screen.getByRole("group", { name: "Classés" })).getByRole("option")).toHaveTextContent("Autre");
    expect(screen.getAllByRole("option")).toHaveLength(4);
  });

  it("finds a subfolder by path, skipping assignments already in that folder", async () => {
    render(<DossierPicker {...props} />);
    const search = screen.getByRole("searchbox");
    expect(search).toHaveFocus();
    await userEvent.type(search, "ouest / sante");
    expect(screen.queryByRole("button", { name: /Autre Classé/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^Ouest \/ Santé/ }));
    await waitFor(() => expect(mocks.done).toHaveBeenCalledWith("child"));
    expect(mocks.move).toHaveBeenCalledWith({ workspaceId: "w", contractIds: ["c1", "c3"], dossierId: "child" });
  });

  it("removes only selected contracts from the requested source", async () => {
    render(<DossierPicker {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Retirer du dossier Ouest / Santé" }));
    expect(mocks.move).toHaveBeenCalledWith({ workspaceId: "w", contractIds: ["c2"], dossierId: null });
    expect(mocks.done).toHaveBeenCalledWith(null);
  });

  it("removes the selection from all its sources without changing unassigned rows", async () => {
    render(<DossierPicker {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Retirer de tous les dossiers" }));
    expect(mocks.move).toHaveBeenCalledWith({ workspaceId: "w", contractIds: ["c1", "c2"], dossierId: null });
    expect(mocks.done).toHaveBeenCalledWith(null);
  });

  it("creates a subfolder from the selection and immediately assigns it", async () => {
    render(<DossierPicker {...props} />);
    await userEvent.click(screen.getByRole("button", { name: "Créer un dossier" }));
    await userEvent.type(screen.getByLabelText("Nom du dossier"), "Service");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /Dossier parent/ }), "child");
    await userEvent.click(screen.getByRole("button", { name: "Créer le sous-dossier" }));
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: "w", name: "Service", parentId: "child" }));
    await waitFor(() => expect(mocks.move).toHaveBeenCalledWith({ workspaceId: "w", contractIds: props.contractIds, dossierId: "new" }));
    expect(mocks.done).toHaveBeenCalledWith("new");
  });

  it("keeps the selection untouched if a contract has left its source", async () => {
    render(<DossierPicker {...props} sourceDossierId="root" />);
    await userEvent.click(screen.getByRole("button", { name: /^Ouest \/ Santé/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("La sélection a changé");
    expect(mocks.move).not.toHaveBeenCalled();
    expect(mocks.done).not.toHaveBeenCalled();
  });

  it("does not assign to a deleted destination or report a partial change as successful", async () => {
    render(<DossierPicker {...props} />);
    const destination = screen.getByRole("button", { name: /^Ouest \/ Santé/ });
    mocks.target.mockResolvedValueOnce(null);
    await userEvent.click(destination);
    expect(await screen.findByRole("alert")).toHaveTextContent("Ce dossier n’est plus disponible.");
    expect(mocks.move).not.toHaveBeenCalled();
    mocks.move.mockResolvedValueOnce(1);
    await userEvent.click(destination);
    expect(await screen.findByRole("alert")).toHaveTextContent("1 sur 2");
    expect(mocks.done).not.toHaveBeenCalled();
  });

  it("does not offer actions to users without dossier permission", () => {
    mocks.can.mockReturnValue(false);
    render(<DossierPicker {...props} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.move).not.toHaveBeenCalled();
  });
});
