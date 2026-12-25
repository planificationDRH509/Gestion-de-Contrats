import type { Contract } from "../../data/types";
import type { ContractList } from "../lists/listModel";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ lists: [] as ContractList[], list: vi.fn(() => ({ data: { items: [] as Contract[], total: 0, page: 1, pageSize: 25 }, isLoading: false })) }));
vi.mock("../auth/auth", () => ({ useAuth: () => ({ user: { id: "u", workspaceId: "w" }, can: () => false }) }));
vi.mock("./contractsApi", () => ({
  useContractsList: mocks.list,
  useContractsByIds: () => ({ data: [] }),
  useUpdateContract: () => ({}),
  useAppendContractComments: () => ({}),
  useAssignContractsToDossier: () => ({}), useDeleteContracts: () => ({}), usePrintJob: () => ({}),
  useChangeContractsStatus: () => ({}), useChangeContractsDuration: () => ({}), useUpdateContractComment: () => ({})
}));
vi.mock("../salary-grid/salaryGridApi", () => {
  const entries = [
    { id: "nurse", masculine: "Infirmier", feminine: "Infirmière", category: "Personnel médical", aliases: ["Soignant"], active: true, salaries: [35000] }
  ];
  return { useSalaryGrid: () => ({ entries, data: entries }) };
});
vi.mock("../settings/settingsApi", () => ({ getStoredContractStartDate: () => null, useFiscalYear: () => ({ fiscalYear: "2025-2026" }) }));
vi.mock("../settings/suggestionsApi", () => ({ useInstitutions: () => ({ data: [
  { id: "a", label: "Hôpital de Delmas", department: "Ouest", commune: "Delmas" },
  { id: "b", label: "Hôpital du Cap", department: "Nord", commune: "Cap-Haïtien" }
] }), useAddresses: () => ({ data: [] }) }));
vi.mock("../dossiers/dossiersApi", () => ({
  useRoadmapPages: () => ({}),
  useDossiersList: () => ({ data: [{ id: "dossier-test", workspaceId: "w", name: "Campagne", status: "active", priority: "normal", isEphemeral: false, contractTargetCount: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }] }),
  useDossierContractMetrics: () => ({ data: {} }), useUpdateDossier: () => ({}), useDeleteDossier: () => ({})
}));
vi.mock("./tagsApi", () => ({ useTags: () => ({ data: [{ id: "urgent", name: "Urgent" }] }), useCreateTag: () => ({}), useChangeContractTagAssignments: () => ({}) }));
vi.mock("../auth/usersApi", () => ({ useAppUsers: () => ({ data: [
  { id: "u", fullName: "Louise Louis", username: "louise" },
  { id: "marie", fullName: "Marie Jean", username: "marie" },
  { id: "jean", fullName: "Jean Pierre", username: "jean" },
  { id: "other-marie", fullName: "Marie Jean", username: "marie2" }
] }) }));
vi.mock("../tasks/tasksApi", () => ({ usePrivateTasks: () => ({ data: [] }) }));
vi.mock("../lists/listsApi", () => ({ useContractLists: () => ({ data: mocks.lists }) }));
vi.mock("./pinnedContracts", () => ({ usePinnedContracts: () => ({ ids: [] }) }));
vi.mock("./ContractsImportModal", () => ({ ContractsImportModal: () => null }));
import { ContractsListPage } from "./ContractsListPage";
import { ContractSelectionSession } from "./ContractSelectionSession";
import { getFiscalYearForDate, getTodayDateInputValue } from "../../lib/contractDateFilters";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.list.mockReturnValue({ data: { items: [], total: 0, page: 1, pageSize: 25 }, isLoading: false });
  mocks.lists = [];
  localStorage.clear();
  sessionStorage.clear();
});
function setup() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>
      <Link to="/app/contrats" state={{ dossierView: "dossier-test" }}>Ouvrir les contrats de Campagne</Link>
      <Link to="/app/contrats" state={{ lotView: { id: "lot-a", fiscalYear: "2024-2025" } }}>Voir les contrats du lot</Link>
      <ContractSelectionSession><ContractsListPage /></ContractSelectionSession>
    </MemoryRouter>
  </QueryClientProvider>);
}
function expectParams(params: object) {
  expect(mocks.list).toHaveBeenLastCalledWith(expect.objectContaining(params));
}
function filterButton(name: string) {
  return screen.getByRole("button", { name });
}
async function openContractFilter(name: "Date" | "Durée" | "Sexe" | "Salaire") {
  await userEvent.click(filterButton("Contrat"));
  await userEvent.click(filterButton(name));
}
async function openUserFilter(scope = "Mes contrats") {
  await userEvent.click(filterButton(scope));
  await userEvent.click(filterButton("Sélectionner des personnes"));
}
async function removeFilterChip(title: string) {
  await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
  await userEvent.click(screen.getByTitle(title));
  await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
}

describe("contract list filters", () => {
  it("combines multiple creators with the other filters and can remove or reset them", async () => {
    setup();
    await userEvent.type(screen.getByRole("searchbox", { name: "Rechercher par nom, NIF ou NINU" }), "Louis");
    await userEvent.click(screen.getByRole("button", { name: "Aujourd'hui" }));
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await openContractFilter("Durée");
    await userEvent.click(screen.getByRole("checkbox", { name: "6 mois" }));
    await openUserFilter();
    expect(screen.queryByRole("searchbox", { name: "Rechercher dans Utilisateurs" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
    await userEvent.click(screen.getByRole("checkbox", { name: "Marie Jean (@marie)" }));
    await waitFor(() => expectParams({ createdByIds: ["marie"], onlyMine: false, query: "Louis", durations: [6], dateFilterMode: "day", page: 1 }));
    expect(filterButton("Marie Jean (@marie)")).toHaveTextContent("Marie Jean (@marie)");
    await userEvent.click(screen.getByRole("checkbox", { name: "Jean Pierre" }));
    await userEvent.click(filterButton("Étape"));
    await userEvent.click(screen.getByRole("button", { name: /Signé/ }));
    expectParams({ createdByIds: ["marie", "jean"], status: "signe", durations: [6], query: "Louis", dateFilterMode: "day" });
    await userEvent.click(filterButton("2 personnes"));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Tous les contrats" }));
    expectParams({ createdByIds: undefined, onlyMine: false, status: "signe", durations: [6], page: 1 });
    await openUserFilter("Tous les contrats");
    await userEvent.click(screen.getByRole("checkbox", { name: "Marie Jean (@marie2)" }));
    expectParams({ createdByIds: ["other-marie"] });
    await userEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    expectParams({ createdByIds: undefined, status: undefined, durations: undefined, query: undefined, dateFilterMode: undefined, page: 1 });
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    expect(screen.queryByRole("button", { name: "Utilisateurs" })).not.toBeInTheDocument();
  });

  it("clears the creator selection when returning to Mes contrats without clearing other filters", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Aujourd'hui" }));
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await openUserFilter();
    await userEvent.click(screen.getByRole("checkbox", { name: "Jean Pierre" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Mes contrats" }));
    expectParams({ onlyMine: true, createdByIds: undefined, dateFilterMode: "day", page: 1 });
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    expect(screen.queryByRole("button", { name: "Utilisateurs" })).not.toBeInTheDocument();
  });

  it("reads the persisted En lot state and filters by status", async () => {
    const contract = {
      id: "c1", workspaceId: "w", firstName: "Jean", lastName: "Louis", nif: "1234567890",
      gender: "Homme", address: "Delmas", position: "Infirmier", assignment: "Hôpital",
      salaryNumber: 1000, salaryText: "Mille", durationMonths: 6, status: "liste",
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    } as Contract;
    mocks.list.mockReturnValue({ data: { items: [contract], total: 1, page: 1, pageSize: 25 }, isLoading: false });
    mocks.lists = [{ id: "lot", workspaceId: "w", durationMonths: 6, visaNumber: null, sealedAt: null, version: 1, createdAt: contract.createdAt, history: [], members: [{ ...contract, nif: contract.nif! }] }];
    setup();
    expect(screen.getAllByText("En lot")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /En lot/ })).toBeDisabled();
    expect(screen.queryByText("Signé")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await userEvent.click(filterButton("Étape"));
    await userEvent.click(screen.getByRole("button", { name: /Signé/ }));
    expectParams({ status: "signe" });
    mocks.lists = [];
    mocks.list.mockReturnValue({ data: { items: [{ ...contract, status: "saisie" }], total: 1, page: 1, pageSize: 25 }, isLoading: false });
    await userEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    expect(screen.queryByText("En lot")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Saisie/ })).toBeInTheDocument();
  });

  it("keeps the step menu open and toggles each selected step independently", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await userEvent.click(filterButton("Étape"));
    await userEvent.click(filterButton("Imprimé"));
    await userEvent.click(filterButton("Signé"));
    expectParams({ status: ["imprime", "signe"], page: 1 });
    expect(filterButton("Imprimé")).toHaveAttribute("aria-pressed", "true");
    expect(filterButton("Signé")).toHaveAttribute("aria-pressed", "true");
    expect(filterButton("Toutes les étapes")).toHaveAttribute("aria-pressed", "false");
    expect(document.querySelector(".contract-filter-count")).toHaveTextContent("1");
    await userEvent.click(filterButton("Imprimé"));
    expectParams({ status: "signe" });
    await userEvent.click(filterButton("En lot"));
    await userEvent.click(filterButton("Toutes les étapes"));
    expectParams({ status: undefined });
    expect(filterButton("Toutes les étapes")).toHaveAttribute("aria-pressed", "true");
    expect(filterButton("Étape")).not.toHaveClass("active");
  });

  it("filters En lot from the database even when lists are not cached", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await userEvent.click(filterButton("Étape"));
    await userEvent.click(screen.getByRole("button", { name: /En lot/ }));
    expectParams({ status: "liste", page: 1 });
    mocks.lists = [];
    await userEvent.type(screen.getByRole("searchbox", { name: "Rechercher par nom, NIF ou NINU" }), "Jean");
    expectParams({ status: "liste" });
    await userEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    expectParams({ status: undefined });
  });

  it("opens the selected lot for its own fiscal year without replacing the home filters", async () => {
    mocks.lists = [{ id: "lot-a", workspaceId: "w", durationMonths: 6, version: 1, sealedAt: "2025-03-10",
      createdAt: "2025-01-15", visaNumber: "V-01", history: [],
      members: [{ id: "c1", firstName: "Ana", lastName: "Jean", nif: "0123", position: "Agent", salaryNumber: 100, durationMonths: 6 }] }];
    sessionStorage.setItem("contracts_fiscal_year_filter:w:u", "2025-2026");
    setup();
    await userEvent.click(filterButton("Aujourd'hui"));
    await userEvent.click(screen.getByRole("link", { name: "Voir les contrats du lot" }));
    expectParams({ includeIds: ["c1"], fiscalYear: "2024-2025", onlyMine: false, dateFilterMode: undefined, page: 1 });
    expect(sessionStorage.getItem("contracts_fiscal_year_filter:w:u")).toBe("2025-2026");
    expect(localStorage.getItem("contracts_view_all")).toBeNull();
  });

  it("combines lot membership with other filters and handles empty lots and reset", async () => {
    const member = { id: "c1", firstName: "Ana", lastName: "Jean", nif: "0123", position: "Agent", salaryNumber: 100, durationMonths: 6 };
    const lot: ContractList = { id: "lot-a", workspaceId: "w", durationMonths: 6, version: 1, sealedAt: null,
      createdAt: new Date().toISOString(), visaNumber: "V-01", history: [], members: [member] };
    mocks.lists = [lot, { ...lot, id: "lot-b", visaNumber: "V-02", sealedAt: lot.createdAt,
      members: [{ ...member, id: "c2" }] }, { ...lot, id: "empty", members: [] }];
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Aujourd'hui" }));
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await userEvent.click(filterButton("Lots"));
    await userEvent.click(screen.getByRole("checkbox", { name: /LOT-0/ }));
    expectParams({ includeIds: [], dateFilterMode: "day", page: 1 });
    await userEvent.click(screen.getByRole("checkbox", { name: /LOT-1.*V-01/ }));
    expectParams({ includeIds: ["c1"] });
    await userEvent.click(screen.getByRole("checkbox", { name: /LOT-1.*V-02/ }));
    expectParams({ includeIds: ["c1", "c2"], dateFilterMode: "day" });
    await removeFilterChip("Retirer le filtre par lot");
    expectParams({ includeIds: undefined, dateFilterMode: "day" });
    await userEvent.click(filterButton("Lots"));
    await userEvent.click(screen.getByRole("checkbox", { name: /LOT-0/ }));
    await userEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    expectParams({ includeIds: undefined, dateFilterMode: undefined, page: 1 });
  });

  it("selects a fiscal year independently of dates and restores the current year on reset", async () => {
    setup();
    const currentYear = getFiscalYearForDate(new Date());
    expectParams({ fiscalYear: currentYear, dateFilterMode: undefined });
    await userEvent.click(filterButton("Mes contrats"));
    const yearSelect = screen.getByRole("combobox", { name: "Exercice fiscal" });
    expect(yearSelect).toHaveValue(currentYear);
    await userEvent.selectOptions(yearSelect, "2024-2025");
    expectParams({ fiscalYear: "2024-2025", dateFilterMode: undefined, page: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Aujourd'hui" }));
    expectParams({ fiscalYear: "2024-2025", dateFilterMode: "day" });
    await userEvent.click(screen.getByRole("button", { name: "Aujourd'hui" }));
    expectParams({ fiscalYear: "2024-2025", dateFilterMode: undefined });
    await userEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    expectParams({ fiscalYear: currentYear, dateFilterMode: undefined, page: 1 });
    expect(filterButton("Mes contrats")).not.toHaveTextContent(currentYear);
    await userEvent.click(filterButton("Mes contrats"));
    expect(screen.getByRole("combobox", { name: "Exercice fiscal" })).toHaveValue(currentYear);
  });

  it("keeps the selected creators when changing years and provides a separate button next to both scopes", async () => {
    setup();
    await userEvent.click(filterButton("Mes contrats"));
    expect(screen.getAllByRole("menuitemradio").map(item => item.textContent)).toEqual(["Mes contrats", "Tous les contrats"]);
    await userEvent.keyboard("{End}{Tab}");
    expect(filterButton("Sélectionner des personnes")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expectParams({ onlyMine: true, createdByIds: undefined });
    await userEvent.click(screen.getByRole("checkbox", { name: "Jean Pierre" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Marie Jean (@marie)" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Exercice fiscal" }), "2024-2025");
    expectParams({ onlyMine: false, createdByIds: ["jean", "marie"], fiscalYear: "2024-2025", page: 1 });
    expect(filterButton("2 personnes")).not.toHaveTextContent("2024-2025");
    await userEvent.click(filterButton("2 personnes"));
    expect(screen.getByRole("combobox", { name: "Exercice fiscal" })).toHaveValue("2024-2025");
    expect(screen.getByRole("menuitemradio", { name: "Tous les contrats" })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Tous les contrats" }));
    expectParams({ onlyMine: false, createdByIds: undefined, fiscalYear: "2024-2025" });
    expect(filterButton("Tous les contrats")).not.toHaveTextContent("2024-2025");
  });

  it("shows the total across pages and updates it with filters and scope", async () => {
    mocks.list.mockImplementation((params?: { query?: string; onlyMine?: boolean }) => ({
      data: { items: [], total: params?.query ? 0 : params?.onlyMine ? 72 : 130, page: 1, pageSize: 25 },
      isLoading: false
    }));
    setup();
    const badge = screen.getByRole("status", { name: "Nombre de contrats" });
    expect(badge).toHaveTextContent("72");
    await userEvent.click(screen.getByRole("button", { name: "Mes contrats" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Tous les contrats" }));
    expect(badge).toHaveTextContent("130");
    await userEvent.type(screen.getByRole("searchbox", { name: "Rechercher par nom, NIF ou NINU" }), "Jean");
    await waitFor(() => expect(badge).toHaveTextContent("0"));
    await userEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    expect(badge).toHaveTextContent("130");
  });

  it("combines the dossier filter with a date and clears them independently", async () => {
    setup();
    await userEvent.click(filterButton("Aujourd'hui"));
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await userEvent.click(filterButton("Dossiers"));
    await userEvent.click(filterButton("Avec"));
    expectParams({ dossierIds: "any", dossierId: undefined, dateFilterMode: "day", page: 1 });
    await userEvent.click(filterButton("Sans"));
    expectParams({ dossierIds: undefined, dossierId: null, dateFilterMode: "day" });
    await userEvent.click(filterButton("Tous"));
    expectParams({ dossierIds: undefined, dossierId: undefined, dateFilterMode: "day" });
    await userEvent.click(screen.getByRole("checkbox", { name: "Campagne" }));
    expectParams({ dossierId: "dossier-test", dossierIds: undefined, dateFilterMode: "day" });
    expect(document.querySelector(".contract-filter-count")).toHaveTextContent("2");
    await removeFilterChip("Retirer le filtre dossier");
    expectParams({ dossierId: undefined, dossierIds: undefined, dateFilterMode: "day" });
    await userEvent.click(filterButton("Dossiers"));
    await userEvent.click(filterButton("Sans"));
    await userEvent.click(filterButton("Réinitialiser"));
    expectParams({ dossierId: undefined, dossierIds: undefined, dateFilterMode: undefined });
  });

  it("opens current fiscal year contracts in a dossier without retaining unrelated filters", async () => {
    setup();
    await userEvent.type(screen.getByRole("searchbox", { name: "Rechercher par nom, NIF ou NINU" }), "Jean");
    await userEvent.click(screen.getByRole("button", { name: "Aujourd'hui" }));
    expect(screen.queryByRole("button", { name: "Dossiers" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Ouvrir les contrats de Campagne" }));
    expectParams({ dossierId: "dossier-test", onlyMine: false, query: undefined, dateFilterMode: undefined, fiscalYear: getFiscalYearForDate(new Date()), page: 1 });
    expect(screen.getByRole("button", { name: "Tous les contrats" })).toBeInTheDocument();
  });

  it("selects the contract scope from the view button and remembers it on remount", async () => {
    setup();
    expectParams({ onlyMine: true });
    const trigger = screen.getByRole("button", { name: "Mes contrats" });
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    await userEvent.click(trigger);
    expect(screen.getByRole("menuitemradio", { name: "Mes contrats" })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Tous les contrats" }));
    expectParams({ onlyMine: false, page: 1 });
    expect(localStorage.getItem("contracts_view_all")).toBe("true");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    cleanup();
    setup();
    const savedTrigger = screen.getByRole("button", { name: "Tous les contrats" });
    expectParams({ onlyMine: false });
    await userEvent.click(savedTrigger);
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Mes contrats" }));
    expectParams({ onlyMine: true, page: 1 });
    expect(localStorage.getItem("contracts_view_all")).toBe("false");
    expect(screen.getByRole("button", { name: "Mes contrats" })).toHaveFocus();
  });

  it("keeps Date in the filter panel and toggles today directly from the toolbar", async () => {
    setup();
    expect(screen.queryByRole("button", { name: "Date" })).not.toBeInTheDocument();
    const today = screen.getByRole("button", { name: "Aujourd'hui" });
    await userEvent.click(today);
    expectParams({ dateFilterMode: "day", dateFilterDate: getTodayDateInputValue(), page: 1 });
    expect(today).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(today);
    expectParams({ dateFilterMode: undefined, fiscalYear: getFiscalYearForDate(new Date()), dateFilterDate: undefined, page: 1 });
    expect(today).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await openContractFilter("Date");
    await userEvent.click(screen.getByRole("button", { name: /Semaine actuelle/ }));
    expectParams({ dateFilterMode: "week" });
    await userEvent.click(today);
    expectParams({ dateFilterMode: "day", dateFilterDate: getTodayDateInputValue(), page: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    expect(today).toHaveAttribute("aria-pressed", "false");
  });
  it("applies a single creation date independently of today and a date range", async () => {
    setup();
    const today = filterButton("Aujourd'hui");
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await openContractFilter("Date");
    const day = screen.getByLabelText("Date précise");
    expect(screen.queryByLabelText("Date de fin")).not.toBeInTheDocument();
    fireEvent.change(day, { target: { value: "" } });
    expect(filterButton("Appliquer")).toBeDisabled();
    fireEvent.change(day, { target: { value: "2024-02-29" } });
    expectParams({ dateFilterMode: undefined });
    await userEvent.click(filterButton("Appliquer"));
    expectParams({ dateFilterMode: "day", dateFilterDate: "2024-02-29", dateFilterStart: undefined, dateFilterEnd: undefined, page: 1 });
    expect(today).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(filterButton("Contrat"));
    expect(filterButton("Date")).toHaveAttribute("aria-description", "29/02/2024");
    await userEvent.click(filterButton("Date"));
    expect(screen.getByLabelText("Date précise")).toHaveValue("2024-02-29");
    await userEvent.click(filterButton("Période"));
    fireEvent.change(screen.getByLabelText("Date de début"), { target: { value: "2024-02-21" } });
    fireEvent.change(screen.getByLabelText("Date de fin"), { target: { value: "2024-02-25" } });
    await userEvent.click(filterButton("Appliquer la période"));
    expectParams({ dateFilterMode: "range", dateFilterDate: undefined, dateFilterStart: "2024-02-21", dateFilterEnd: "2024-02-25" });
    await openContractFilter("Date");
    expect(filterButton("Période")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(filterButton("Jour précis"));
    fireEvent.change(screen.getByLabelText("Date précise"), { target: { value: "2024-02-24" } });
    await userEvent.click(filterButton("Appliquer"));
    expectParams({ dateFilterMode: "day", dateFilterDate: "2024-02-24", dateFilterStart: undefined, dateFilterEnd: undefined });
    await userEvent.click(today);
    expectParams({ dateFilterMode: "day", dateFilterDate: getTodayDateInputValue() });
    expect(today).toHaveAttribute("aria-pressed", "true");
  });

  it("combines durations with other filters and supports removal and reset", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await openContractFilter("Durée");
    await userEvent.click(screen.getByRole("checkbox", { name: "6 mois" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "12 mois" }));
    expectParams({ durations: [6, 12], page: 1 });
    await userEvent.click(filterButton("Retour"));
    await userEvent.click(filterButton("Étape"));
    await userEvent.click(screen.getByRole("button", { name: /Imprimé/ }));
    expectParams({ durations: [6, 12], status: "imprime" });
    await removeFilterChip("Retirer le filtre durée");
    expectParams({ durations: undefined, status: "imprime", page: 1 });
    await openContractFilter("Durée");
    await userEvent.click(screen.getByRole("checkbox", { name: "9 mois" }));
    await userEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    expectParams({ durations: undefined, status: undefined, page: 1 });
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    expect(screen.queryByTitle("Retirer le filtre durée")).not.toBeInTheDocument();
  });
  it("resets the tag even when it is the only active filter", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Post-it" }));
    await userEvent.click(screen.getByRole("button", { name: /Urgent/ }));
    expectParams({ tagId: "urgent" });
    await userEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    expectParams({ tagId: undefined, page: 1 });
    expect(screen.queryByTitle("Retirer le filtre Post-it")).not.toBeInTheDocument();
  });

  it("clears gender and salary with the contract group while keeping stage and lot filters", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await userEvent.click(filterButton("Étape"));
    await userEvent.click(screen.getByRole("button", { name: /Imprimé/ }));
    await userEvent.click(filterButton("Lots"));
    await userEvent.click(filterButton("Sans"));
    await openContractFilter("Sexe");
    await userEvent.click(filterButton("Femme"));
    await userEvent.click(filterButton("Retour"));
    await userEvent.click(filterButton("Salaire"));
    await userEvent.type(screen.getByLabelText("Salaire minimum"), "35000");
    await userEvent.click(filterButton("Retour"));
    expect(filterButton("Salaire")).toHaveAttribute("aria-description", "≥ 35000 HTG");
    expect(document.querySelector(".contract-filter-count")).toHaveTextContent("4");
    await userEvent.click(filterButton("Effacer ce filtre"));
    expect(document.querySelector(".contract-filter-count")).toHaveTextContent("2");
    expect(filterButton("Contrat")).not.toHaveClass("active");
    expect(filterButton("Étape")).toHaveClass("active");
    expect(filterButton("Lots")).toHaveClass("active");
  });

  it("uses one searchable job for both genders and aliases, combined with type and printed status", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await userEvent.click(filterButton("Affectation"));
    expect(screen.queryByRole("button", { name: "Type de personnel" })).not.toBeInTheDocument();
    await userEvent.click(filterButton("Fonction"));
    const search = screen.getByRole("searchbox", { name: "Rechercher dans Fonction" });
    expect(screen.queryByRole("checkbox", { name: "Infirmière" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Soignant" })).not.toBeInTheDocument();
    await userEvent.type(search, "infirmière");
    const nurse = screen.getByRole("checkbox", { name: "Infirmier" });
    await userEvent.click(nurse);
    await userEvent.clear(search);
    await userEvent.type(search, "soignant");
    expect(screen.getByRole("checkbox", { name: "Infirmier" })).toBeChecked();
    await userEvent.click(filterButton("Type de personnel"));
    await userEvent.click(screen.getByRole("checkbox", { name: "Personnel médical" }));
    await userEvent.click(filterButton("Fonctions"));
    expect(screen.getByRole("checkbox", { name: "Infirmier" })).toBeChecked();
    expect(filterButton("Type de personnel")).toHaveTextContent("1");
    expect(document.querySelector(".contract-filter-count")).toHaveTextContent("2");
    await userEvent.click(filterButton("Étape"));
    await userEvent.click(screen.getByRole("button", { name: /Imprimé/ }));
    expectParams({ all: true, status: "imprime", page: 1 });
    await removeFilterChip("Retirer le filtre par type de personnel");
    await removeFilterChip("Retirer le filtre poste");
    expect(document.querySelector(".contract-filter-count")).toHaveTextContent("1");
    expect(filterButton("Étape")).toHaveClass("active");
    expect(filterButton("Affectation")).not.toHaveClass("active");
  });

  it("locks the location implied by a commune and releases it when removed", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await userEvent.click(filterButton("Affectation"));
    await userEvent.click(filterButton("Commune"));
    await userEvent.click(screen.getByRole("checkbox", { name: "Delmas" }));
    expectParams({ assignments: ["Hôpital de Delmas"] });
    await userEvent.click(filterButton("Retour"));
    expect(filterButton("Département")).toBeDisabled();
    expect(filterButton("Département")).toHaveTextContent("Ouest");
    expect(filterButton("Institution")).toBeDisabled();
    expect(filterButton("Institution")).toHaveTextContent("Hôpital de Delmas");
    await removeFilterChip("Retirer le filtre commune");
    await userEvent.click(filterButton("Affectation"));
    expect(filterButton("Département")).toBeEnabled();
    expect(filterButton("Institution")).toBeEnabled();
    expectParams({ assignments: undefined });
    await userEvent.click(filterButton("Département"));
    await userEvent.click(screen.getByRole("checkbox", { name: "Nord" }));
    expectParams({ assignments: ["Hôpital du Cap"], page: 1 });
    await userEvent.click(filterButton("Retour"));
    expect(filterButton("Commune")).toBeDisabled();
    expect(filterButton("Commune")).toHaveTextContent("Cap-Haïtien");
    expect(filterButton("Institution")).toBeDisabled();
    expect(filterButton("Institution")).toHaveTextContent("Hôpital du Cap");
    await userEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    await userEvent.click(filterButton("Affectation"));
    expect(filterButton("Commune")).toBeEnabled();
    expect(filterButton("Institution")).toBeEnabled();
  });

  it("derives commune and department from institutions and permits multiple institutions", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await userEvent.click(filterButton("Affectation"));
    await userEvent.click(filterButton("Institution"));
    await userEvent.click(screen.getByRole("checkbox", { name: "Hôpital de Delmas" }));
    await userEvent.click(filterButton("Retour"));
    expect(filterButton("Département")).toBeDisabled();
    expect(filterButton("Département")).toHaveTextContent("Ouest");
    expect(filterButton("Commune")).toBeDisabled();
    expect(filterButton("Commune")).toHaveTextContent("Delmas");
    await userEvent.click(filterButton("Institution"));
    expect(screen.getByRole("checkbox", { name: "Hôpital de Delmas" })).toBeChecked();
    await userEvent.click(screen.getByRole("checkbox", { name: "Hôpital du Cap" }));
    expectParams({ assignments: ["Hôpital de Delmas", "Hôpital du Cap"] });
    await userEvent.click(filterButton("Retour"));
    expect(filterButton("Département")).toBeEnabled();
    expect(filterButton("Commune")).toBeEnabled();
    await userEvent.click(filterButton("Département"));
    await userEvent.click(screen.getByRole("checkbox", { name: "Nord" }));
    expectParams({ assignments: ["Hôpital du Cap"] });
    await userEvent.click(filterButton("Retour"));
    expect(filterButton("Institution")).toBeDisabled();
    expect(filterButton("Institution")).toHaveTextContent("Hôpital du Cap");
  });

  it("clears all explicit location filters from the group without clearing the contract date", async () => {
    setup();
    await userEvent.click(filterButton("Aujourd'hui"));
    await userEvent.click(screen.getByRole("button", { name: /Filtres/ }));
    await userEvent.click(filterButton("Affectation"));
    await userEvent.click(filterButton("Institution"));
    await userEvent.click(screen.getByRole("checkbox", { name: "Hôpital de Delmas" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Hôpital du Cap" }));
    await userEvent.click(filterButton("Retour"));
    await userEvent.click(filterButton("Département"));
    await userEvent.click(screen.getByRole("button", { name: /^Tou(s|tes)$/ }));
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2);
    await userEvent.click(filterButton("Retour"));
    await userEvent.click(filterButton("Effacer ce filtre"));
    expectParams({ assignments: undefined, dateFilterMode: "day", page: 1 });
    expect(filterButton("Effacer ce filtre")).toBeDisabled();
  });
});
