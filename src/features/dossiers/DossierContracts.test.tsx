import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Contract, ContractListParams, Dossier } from "../../data/types";
import { matchesContractSearch } from "../../lib/personSearch";
import { DossierContracts } from "./DossierContracts";

vi.mock("../spelling/localSpelling", () => ({ useCardSpelling: () => () => undefined }));

const mock = vi.hoisted(() => ({
  contracts: [] as Contract[], folders: [] as Dossier[], mobile: false, allowed: true,
  list: vi.fn(), assign: vi.fn(), byIds: vi.fn(), getFolder: vi.fn()
}));
vi.mock("../auth/auth", () => ({ useAuth: () => ({
  user: { id: "u", workspaceId: "w" }, can: () => mock.allowed
}) }));
vi.mock("../../lib/useIsMobileViewport", () => ({ useIsMobileViewport: () => mock.mobile }));
vi.mock("../../data/dataProvider", () => ({ getDataProvider: () => ({
  contracts: { getByIds: mock.byIds }, dossiers: { getById: mock.getFolder }
}) }));
vi.mock("./dossiersApi", () => ({ useDossiersList: () => ({ data: mock.folders }) }));
vi.mock("../contracts/contractsApi", () => ({
  useContractsList: mock.list,
  useAssignContractsToDossier: () => ({ mutateAsync: mock.assign }),
  useContractsByIds: (ids: string[], workspaceId: string) => ({
    data: mock.contracts.filter(c => ids.includes(c.id)),
    refetch: async () => ({ data: await mock.byIds(ids, workspaceId) })
  })
}));

const folder: Dossier = {
  id: "north", workspaceId: "w", name: "Nord", status: "active", isEphemeral: false,
  priority: "normal", contractTargetCount: 0, createdAt: "2026-01-10", updatedAt: "2026-01-10"
};
const child: Dossier = { ...folder, id: "city", parentId: folder.id, name: "Cap" };
const panel = (dossier = folder) => <MemoryRouter><DossierContracts dossier={dossier} canManage /></MemoryRouter>;
const contract = (id: number, dossierId: string | null = folder.id): Contract => ({
  id: String(id), dossierId, workspaceId: "w", firstName: "Marie", lastName: "Jean" + id, applicantId: null,
  gender: "Femme", status: id % 2 ? "saisie" : "signe", position: "Secrétaire", assignment: "Nord",
  address: "", salaryText: "", salaryNumber: 0, durationMonths: 1, createdAt: "2025-04-30", updatedAt: "2026-05-01"
});
beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  mock.mobile = false;
  mock.allowed = true;
  mock.folders = [folder, child];
  mock.contracts = [contract(20, null), contract(21, child.id), ...Array.from({ length: 13 }, (_, i) => contract(i))];
  mock.byIds.mockImplementation((ids: string[]) => mock.contracts.filter(c => ids.includes(c.id)));
  mock.getFolder.mockImplementation((id: string) => mock.folders.find(f => f.id === id));
  mock.list.mockImplementation(({ workspaceId, dossierId, query, page = 1, pageSize = 6, all }: ContractListParams) => {
    const set = mock.contracts.filter(c => c.workspaceId === workspaceId && (dossierId === undefined || c.dossierId === dossierId) &&
      (!query || matchesContractSearch(c, query)));
    return { data: { items: all ? set : set.slice((page - 1) * pageSize, page * pageSize), total: set.length } };
  });
  mock.assign.mockImplementation(async ({ contractIds }: { contractIds: string[] }) => contractIds.length);
});
afterEach(cleanup);

describe("DossierContracts", () => {
  it("filters direct contracts before pagination and searches within the chosen progress group", async () => {
    render(panel());
    expect(screen.getByText("1 – 6 sur 13")).toBeVisible();
    expect(screen.getByRole("link", { name: "Ouvrir le contrat de Marie Jean0" })).toHaveAttribute("href", "/app/contrats/0");
    await userEvent.selectOptions(screen.getByRole("combobox"), "done");
    expect(screen.getByText("1 – 6 sur 7")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Page suivante" }));
    expect(screen.getByText("Marie Jean12")).toBeVisible();
    await userEvent.selectOptions(screen.getByRole("combobox"), "remaining");
    expect(screen.getAllByRole("link", { name: /^Ouvrir le contrat/ })).toHaveLength(6);
    await userEvent.type(screen.getByRole("searchbox"), "Jean11");
    expect(await screen.findByText("Marie Jean11")).toBeVisible();
    expect(screen.getAllByRole("link", { name: /^Ouvrir le contrat/ })).toHaveLength(1);
    expect(mock.assign).not.toHaveBeenCalled();
  });

  it("moves only checked rows across pages to the chosen subfolder", async () => {
    render(panel());
    await userEvent.click(screen.getByLabelText("Sélectionner Marie Jean0"));
    expect(screen.queryByRole("button", { name: "Voir dans Contrats" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Page suivante" }));
    await userEvent.click(screen.getByLabelText("Sélectionner Marie Jean6"));
    await userEvent.click(screen.getByRole("button", { name: "Déplacer" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.queryByRole("button", { name: "Nord" })).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Nord / Cap" }));
    expect(mock.assign).toHaveBeenCalledWith({ workspaceId: "w", contractIds: ["0", "6"], dossierId: "city" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("resets the selection and page on switching folders", async () => {
    const view = render(panel());
    await userEvent.click(screen.getByLabelText("Sélectionner Marie Jean0"));
    await userEvent.click(screen.getByRole("button", { name: "Page suivante" }));
    view.rerender(panel(child));
    expect(screen.getByText("Marie Jean21")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Déplacer" })).toBeNull();
    expect(mock.assign).not.toHaveBeenCalled();
  });

  it("shows the original path, excludes existing members, and validates before adding", async () => {
    render(panel());
    expect(screen.getByRole("link", { name: "Nouveau contrat" })).toHaveAttribute("href", "/app/contrats/nouveau?dossierId=north");
    await userEvent.click(screen.getByRole("button", { name: "Ajouter des contrats" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Nord / Cap")).toBeVisible();
    expect(dialog.getByRole("link", { name: "Nouveau contrat" })).toHaveAttribute("href", "/app/contrats/nouveau?dossierId=north");
    expect(dialog.getByLabelText("Sélectionner Marie Jean0")).toBeDisabled();
    await userEvent.click(dialog.getByLabelText("Sélectionner Marie Jean20"));
    await userEvent.click(dialog.getByLabelText("Sélectionner Marie Jean21"));
    expect(mock.assign).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Déplacer (2)" }));
    expect(mock.byIds).toHaveBeenCalledWith(["20", "21"], "w");
    expect(mock.assign).toHaveBeenCalledWith({ workspaceId: "w", contractIds: ["20", "21"], dossierId: "north" });
  });

  it("does not overwrite a concurrent reassignment", async () => {
    render(panel());
    await userEvent.click(screen.getByRole("button", { name: "Ajouter des contrats" }));
    const dialog = within(screen.getByRole("dialog"));
    await userEvent.click(dialog.getByLabelText("Sélectionner Marie Jean20"));
    mock.byIds.mockResolvedValueOnce([contract(20, child.id)]);
    await userEvent.click(dialog.getByRole("button", { name: "Ajouter (1)" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("La sélection a changé");
    expect(mock.assign).not.toHaveBeenCalled();
  });

  it("lets readers and managers open details without editing on mobile", async () => {
    mock.mobile = true;
    mock.allowed = false;
    const view = render(panel());
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("button", { name: "Voir dans Contrats" })).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Ajouter des contrats" })).toBeNull();
    mock.allowed = true;
    view.rerender(panel());
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Marie Jean0/ }));
    expect(screen.getByText("Affectation")).toBeVisible();
    view.rerender(panel({ ...folder, status: "classified" }));
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("link", { name: "Nouveau contrat" })).toBeNull();
    expect(screen.getByRole("button", { name: "Voir dans Contrats" })).toBeVisible();
    expect(screen.queryByRole("link", { name: /Modifier/ })).toBeNull();
  });
});
