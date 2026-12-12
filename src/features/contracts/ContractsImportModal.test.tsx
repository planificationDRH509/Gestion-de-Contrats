import "../../test/importStorage";
import { recordImportEntry } from "./contractImportBatch";
import { LEGACY_MINISTER, type MinisterRegistry } from "../../lib/ministers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ContractsImportModal } from "./ContractsImportModal";
import { loadContractImportDraft, saveContractImportDraft, saveImportMapping } from "./contractImportDraft";
import { buildImportEditableRows, inferImportMapping, parsePastedContractTable } from "./contractImport";
import type { Applicant, Contract } from "../../data/types";
import { loadDb, saveDb } from "../../data/local/localDb";

const mocks = vi.hoisted(() => ({ registry: undefined as MinisterRegistry | undefined, applicants: [] as Applicant[], contracts: [] as Contract[], mutate: vi.fn(), undo: vi.fn() }));
vi.mock("../settings/ministersApi", () => ({ useMinisters: () => ({ registry: mocks.registry }) }));
vi.mock("./contractsApi", () => ({
  useImportApplicantMatches: () => ({ data: mocks.applicants, isPending: false, isFetching: false, isError: false }),
  useImportContractHistory: () => ({ data: mocks.contracts, isPending: false, isFetching: false, isError: false }),
  useUndoContractImport: () => ({ mutateAsync: mocks.undo, isPending: false }),
  useImportContracts: () => ({ mutateAsync: mocks.mutate, isPending: false })
}));
vi.mock("../identification/identificationApi", () => ({ useUpdateIdentification: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("../auth/auth", () => ({ useAuth: () => ({ can: () => true, user: { id: "u", workspaceId: "w" } }) }));
vi.mock("../dossiers/dossiersApi", () => ({ useDossierContractMetrics: () => ({ data: {} }) }));
vi.mock("../salary-grid/salaryGridApi", () => ({ useSalaryGrid: () => ({ entries: [], data: undefined }) }));
vi.mock("../settings/settingsApi", async importOriginal => ({ ...await importOriginal<typeof import("../settings/settingsApi")>(), useFiscalYear: () => ({ fiscalYear: "2026-2027" }) }));
const text = "NIF\tNom\tPrénom\tSexe\tAdresse\tTéléphone\tSalaire\tPoste\tAffectation\tDurée\n1234567890\tLouis\tJean\tHomme\t\t\t30000\tAgent\tMSPP\t12\n1234567891\tPierre\tAnne\tFemme\t\t\t30000\tAgent\tMSPP\t12";
const props = { isOpen: true, workspaceId: "w", currentUserId: "u", currentUserName: "User", dossiers: [], appUsers: [], existingContracts: [], onClose: vi.fn(), onImported: vi.fn() };
afterEach(cleanup);
beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); mocks.registry = undefined; mocks.applicants = []; mocks.contracts = []; });
async function paste(value = text, duration = "12") {
  fireEvent.change(screen.getByPlaceholderText("Collez les lignes copiées depuis Excel"), { target: { value } });
  await waitFor(() => expect(screen.getByLabelText("NIF, ligne 2")).toBeInTheDocument());
  if (duration) fireEvent.change(screen.getByLabelText("Durée par défaut (mois)"), { target: { value: duration } });
}
async function renderModal(element = <ContractsImportModal {...props} />) {
  const view = render(element);
  await waitFor(() => expect(document.querySelector("fieldset")).not.toBeDisabled());
  return view;
}

describe("import review", () => {
  it("requires a batch duration when the column is absent and preserves row overrides", async () => {
    mocks.mutate.mockResolvedValue({ contracts: [], failures: [] });
    await renderModal();
    await paste(text.split("\n").map(line => line.slice(0, line.lastIndexOf("\t"))).join("\n"), "");
    const button = screen.getByRole("button", { name: "Importer 2 contrat(s)" });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Durée par défaut (mois)"), { target: { value: "7" } });
    expect(screen.getByLabelText("Durée, ligne 2")).toHaveValue("7");
    fireEvent.change(screen.getByLabelText("Durée, ligne 3"), { target: { value: "4" } });
    fireEvent.click(button);
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalled());
    expect(mocks.mutate.mock.calls[0][0].rows.map((row: Contract) => row.durationMonths)).toEqual([7, 4]);
    await waitFor(() => expect(document.querySelector("fieldset")).not.toBeDisabled());
    await paste(text, "");
    await waitFor(() => expect(screen.getByLabelText("Durée par défaut (mois)")).toHaveValue(""));
    expect(button).toBeDisabled();
  });

  it("requires a batch choice even with Excel durations and applies individual edits afterwards", async () => {
    mocks.mutate.mockResolvedValue({ contracts: [], failures: [] });
    await renderModal();
    await paste(text.replace(/12$/, "8"), "");
    const button = screen.getByRole("button", { name: "Importer 2 contrat(s)" });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Durée par défaut (mois)"), { target: { value: "6" } });
    expect(screen.getByLabelText("Durée, ligne 2")).toHaveValue("6");
    expect(screen.getByLabelText("Durée, ligne 3")).toHaveValue("6");
    fireEvent.change(screen.getByLabelText("Durée, ligne 3"), { target: { value: "4" } });
    fireEvent.click(button);
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalled());
    expect(mocks.mutate.mock.calls[0][0].rows.map((row: Contract) => row.durationMonths)).toEqual([6, 4]);
    await waitFor(() => expect(document.querySelector("fieldset")).not.toBeDisabled());
  });

  it("restores edits, selection and removed rows without rebuilding the pasted source", async () => {
    const table = parsePastedContractTable(text);
    const mapping = inferImportMapping(table.headers);
    const rows = buildImportEditableRows(table, mapping);
    rows[0].address = "Jacmel"; rows[1].excluded = true;
    await saveContractImportDraft("w", "u", { clipboardText: text, mapping, editableRows: rows, selectedRowIds: [rows[0].id], bulkField: "assignment", bulkValue: "", selectedDossierId: "", responsibleUserId: "u" });
    const view = await renderModal(<ContractsImportModal {...props} />);
    expect(screen.getByLabelText("Adresse (optionnelle), ligne 2")).toHaveValue("Jacmel");
    expect(screen.getByLabelText("Sélectionner la ligne 3")).not.toBeChecked();
    expect(screen.getByLabelText("Adresse (optionnelle), ligne 3")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Adresse (optionnelle), ligne 2"), { target: { value: "Les Cayes" } });
    fireEvent.click(screen.getByText("Fermer", { selector: "button" }));
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    view.rerender(<ContractsImportModal {...props} isOpen={false} />);
    view.rerender(<ContractsImportModal {...props} />);
    await waitFor(() => expect(document.querySelector("fieldset")).not.toBeDisabled());
    expect(screen.getByLabelText("Adresse (optionnelle), ligne 2")).toHaveValue("Les Cayes");
    expect((await loadContractImportDraft("w", "u"))?.editableRows[0].contractId).toBe(rows[0].contractId);
  });

  it("preserves absent optional fields and allows explicit erasure", async () => {
    mocks.applicants = [{ id: "123-456-789-0", workspaceId: "w", nif: "123-456-789-0", firstName: "Jean", lastName: "Louis", gender: "Homme", address: "Jacmel", phone: "37123456", createdAt: "2025-01-01", updatedAt: "2025-01-01" }];
    await renderModal(<ContractsImportModal {...props} />); await paste();
    expect(screen.getByLabelText("Adresse (optionnelle), ligne 2")).toHaveValue("Jacmel");
    expect(screen.getByLabelText("Téléphone (optionnel), ligne 2")).toHaveValue("37123456");
    fireEvent.click(screen.getByLabelText("Effacer Téléphone (optionnel), ligne 2"));
    expect(screen.getByLabelText("Téléphone (optionnel), ligne 2")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Voir les différences de la ligne 2" }));
    expect(screen.getByText("37123456", { selector: "p" })).toBeInTheDocument();
  });

  it("filters errors and highlights the exact invalid cell", async () => {
    await renderModal(<ContractsImportModal {...props} />); await paste(text.replace("1234567891", "123"));
    expect(screen.getByLabelText("NIF, ligne 3")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Prénom, ligne 3")).not.toHaveAttribute("aria-invalid");
    fireEvent.click(screen.getByRole("button", { name: /^Erreurs/ }));
    expect(screen.queryByLabelText("NIF, ligne 2")).not.toBeInTheDocument();
    expect(screen.getByLabelText("NIF, ligne 3")).toBeInTheDocument();
  });

  it("keeps the result open and persists receipts so only failed rows are retried", async () => {
    mocks.mutate.mockImplementation(async input => {
      const contract = { id: input.rows[0].contractId };
      await input.onRowResult({ contractId: input.rows[0].contractId, contract });
      await input.onRowResult({ contractId: input.rows[1].contractId, error: "Ligne 3 — Erreur" });
      return { contracts: [contract], failures: [{ error: "Erreur" }] };
    });
    await renderModal(<ContractsImportModal {...props} />); await paste();
    fireEvent.click(screen.getByRole("button", { name: "Importer 2 contrat(s)" }));
    await waitFor(() => expect(screen.getByText("1 importée(s)")).toBeInTheDocument());
    await waitFor(() => expect(document.querySelector("fieldset")).not.toBeDisabled());
    expect(screen.getByText("1 à corriger")).toBeInTheDocument();
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Toutes 2" }));
    expect(screen.getByLabelText("NIF, ligne 2")).toBeDisabled();
    expect((await loadContractImportDraft("w", "u"))?.editableRows[0].importedContractId).toBeTruthy();
    expect(screen.getByRole("button", { name: "Importer 1 contrat(s)" })).toBeEnabled();
  });
  it("ignores historical same-year contracts beyond the displayed page without showing an error", async () => {
    mocks.contracts = [{ id: "outside-page", workspaceId: "w", applicantId: "123-456-789-0", nif: "123-456-789-0", firstName: "Jean", lastName: "Louis", gender: "Homme", address: "Jacmel", status: "saisie", position: "Directeur", assignment: "Nord", salaryNumber: 40000, salaryText: "", durationMonths: 6, annee_fiscale: "2026-2027", createdAt: "2026-10-01", updatedAt: "2026-10-01" }];
    await renderModal(<ContractsImportModal {...props} existingContracts={[]} />); await paste();
    fireEvent.click(screen.getByRole("button", { name: "Voir les différences de la ligne 2" }));
    expect(screen.getByText("Directeur", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByLabelText("NIF, ligne 2")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByRole("button", { name: "Importer 1 contrat(s)" })).toBeEnabled();
    fireEvent.click(screen.getByLabelText("Sélectionner la ligne 2"));
    expect(screen.getByRole("button", { name: "Importer 1 contrat(s)" })).toBeEnabled();
  });

  it("stops displaying a saved duplicate error when the row is now ignored", async () => {
    mocks.contracts = [{ id: "old", workspaceId: "w", applicantId: "123-456-789-0", nif: "123-456-789-0", firstName: "Jean", lastName: "Louis", gender: "Homme", address: "Delmas", status: "saisie", position: "Agent", assignment: "MSPP", salaryNumber: 30000, salaryText: "", durationMonths: 12, annee_fiscale: "2026-2027", createdAt: "2026-10-01", updatedAt: "2026-10-01" }];
    const table = parsePastedContractTable(text);
    const mapping = inferImportMapping(table.headers);
    const rows = buildImportEditableRows(table, mapping);
    rows[0].importError = "Un contrat existe déjà pour le NIF dans l’année fiscale.";
    await saveContractImportDraft("w", "u", { clipboardText: text, mapping, editableRows: rows, selectedRowIds: rows.map(row => row.id), bulkField: "assignment", bulkValue: "", selectedDossierId: "", responsibleUserId: "u" });
    await renderModal(<ContractsImportModal {...props} />);
    fireEvent.change(screen.getByLabelText("Durée par défaut (mois)"), { target: { value: "7" } });
    expect(screen.queryByText(/Un contrat existe déjà/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("NIF, ligne 2")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByRole("button", { name: "Importer 1 contrat(s)" })).toBeEnabled();
  });

  it("persists a duplicate discovered during import as excluded without counting it as imported or failed", async () => {
    mocks.mutate.mockImplementation(async input => {
      await input.onRowResult({ contractId: input.rows[0].contractId, skipped: true });
      const contract = { id: input.rows[1].contractId };
      await input.onRowResult({ contractId: input.rows[1].contractId, contract });
      return { contracts: [contract], failures: [], skipped: [{ contractId: input.rows[0].contractId, skipped: true }] };
    });
    await renderModal(<ContractsImportModal {...props} />); await paste();
    fireEvent.click(screen.getByRole("button", { name: "Importer 2 contrat(s)" }));
    await waitFor(() => expect(screen.getByText("1 importée(s)")).toBeInTheDocument());
    await waitFor(() => expect(document.querySelector("fieldset")).not.toBeDisabled());
    expect(screen.queryByText("1 à corriger")).not.toBeInTheDocument();
    const saved = (await loadContractImportDraft("w", "u"))!;
    expect(saved.editableRows[0]).toMatchObject({ excluded: true });
    expect(saved.editableRows[0].importError).toBeUndefined();
    expect(saved.editableRows[0].importedContractId).toBeUndefined();
    expect(saved.editableRows[1].importedContractId).toBeTruthy();
  });

  it("reconciles a saved receipt when background synchronization ignores the duplicate", async () => {
    const table = parsePastedContractTable(text);
    const mapping = inferImportMapping(table.headers);
    const rows = buildImportEditableRows(table, mapping);
    rows[0].importedContractId = rows[0].contractId;
    await saveContractImportDraft("w", "u", { clipboardText: text, mapping, editableRows: rows, selectedRowIds: [], bulkField: "assignment", bulkValue: "", selectedDossierId: "", responsibleUserId: "u" });
    await renderModal(<ContractsImportModal {...props} />);
    expect(screen.getByText("1 importée(s)")).toBeInTheDocument();
    const db = loadDb();
    db.outbox.push({ id: "ignored", workspaceId: "w", type: "contract.create", payload: { id: rows[0].contractId },
      createdAt: "2026-10-16", syncedAt: "2026-10-16", skippedDuplicateId: "server-existing" });
    saveDb(db);
    fireEvent(window, new CustomEvent("contribution-offline-sync"));
    await waitFor(() => expect(screen.queryByText("1 importée(s)")).not.toBeInTheDocument());
    fireEvent.click(screen.getByText("Fermer", { selector: "button" }));
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    expect((await loadContractImportDraft("w", "u"))?.editableRows[0]).toMatchObject({ excluded: true });
    expect((await loadContractImportDraft("w", "u"))?.editableRows[0].importedContractId).toBeUndefined();
  });

  it("persists the duplicate choice and submits keep even when new values are invalid", async () => {
    mocks.contracts = [{ id: "old", workspaceId: "w", applicantId: "123-456-789-0", nif: "123-456-789-0", firstName: "Jean", lastName: "Louis", gender: "Homme", address: "Delmas", status: "saisie", position: "Directeur", assignment: "Nord", salaryNumber: 40000, salaryText: "", durationMonths: 6, annee_fiscale: "2026-2027", createdAt: "2026-10-01", updatedAt: "2026-10-01" }];
    mocks.mutate.mockResolvedValue({ contracts: [], failures: [] });
    const view = await renderModal(<ContractsImportModal {...props} />); await paste();
    fireEvent.change(screen.getByLabelText("Salaire, ligne 2"), { target: { value: "incorrect" } });
    fireEvent.click(screen.getByRole("button", { name: "Garder l’ancien" }));
    expect(screen.getByRole("button", { name: "Importer 2 contrat(s)" })).toBeEnabled();
    fireEvent.click(screen.getByText("Fermer", { selector: "button" }));
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    view.rerender(<ContractsImportModal {...props} isOpen={false} />);
    view.rerender(<ContractsImportModal {...props} />);
    await waitFor(() => expect(document.querySelector("fieldset")).not.toBeDisabled());
    expect(screen.getByRole("button", { name: "Garder l’ancien" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Importer 2 contrat(s)" }));
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalled());
    await waitFor(() => expect(document.querySelector("fieldset")).not.toBeDisabled());
    expect(mocks.mutate.mock.calls[0][0].rows[0]).toMatchObject({ duplicateResolution: { contractId: "old", action: "keep" }, salaryNumber: 40000 });
    fireEvent.click(screen.getByRole("button", { name: "Remplacer par le nouveau" }));
    expect(screen.getByRole("button", { name: "Importer 1 contrat(s)" })).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Salaire, ligne 2"), { target: { value: "50000" } });
    fireEvent.click(screen.getByRole("button", { name: "Importer 2 contrat(s)" }));
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalledTimes(2));
    expect(mocks.mutate.mock.calls[1][0].rows[0]).toMatchObject({ duplicateResolution: { contractId: "old", action: "replace" }, salaryNumber: 50000 });
  });

  it("imports valid selected rows while keeping invalid rows for later", async () => {
    mocks.mutate.mockImplementation(async input => {
      const contract = { id: input.rows[0].contractId };
      await input.onRowResult({ contractId: contract.id, contract });
      return { contracts: [contract], failures: [] };
    });
    const view = await renderModal(<ContractsImportModal {...props} />); await paste(text.replace("1234567891", "123"));
    expect(screen.getByRole("button", { name: "Importer 1 contrat(s)" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Importer 1 contrat(s)" }));
    await waitFor(() => expect(screen.getByText("1 importée(s)")).toBeInTheDocument());
    await waitFor(() => expect(document.querySelector("fieldset")).not.toBeDisabled());
    expect(mocks.mutate.mock.calls[0][0].rows).toHaveLength(1);
    expect(screen.queryByLabelText("NIF, ligne 2")).not.toBeInTheDocument();
    expect(screen.getByLabelText("NIF, ligne 3")).toHaveValue("123");
    fireEvent.click(screen.getByText("Fermer", { selector: "button" }));
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    view.rerender(<ContractsImportModal {...props} isOpen={false} />);
    view.rerender(<ContractsImportModal {...props} />);
    await waitFor(() => expect(document.querySelector("fieldset")).not.toBeDisabled());
    expect(screen.getByRole("button", { name: "Restantes 1" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByLabelText("NIF, ligne 3"), { target: { value: "1234567891" } });
    fireEvent.click(screen.getByRole("button", { name: "Importer 1 contrat(s)" }));
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalledTimes(2));
    expect(mocks.mutate.mock.calls[1][0].rows).toHaveLength(1);
    expect(mocks.mutate.mock.calls[1][0].rows[0].nif).toBe("123-456-789-1");
  });

  it("applies a duplicate decision only to selected unresolved rows", async () => {
    mocks.contracts = [0, 1].map(i => ({ id: `old-${i}`, workspaceId: "w", applicantId: `123-456-789-${i}`, nif: `123-456-789-${i}`, firstName: "Jean", lastName: "Louis", gender: "Homme", address: "Delmas", status: "saisie", position: "Agent", assignment: "MSPP", salaryNumber: 30000, salaryText: "", durationMonths: 12, annee_fiscale: "2026-2027", createdAt: "2026-10-01", updatedAt: "2026-10-01" }));
    await renderModal(<ContractsImportModal {...props} />); await paste();
    fireEvent.click(screen.getByLabelText("Sélectionner la ligne 3"));
    fireEvent.click(screen.getByRole("button", { name: "Garder les anciens (1)" }));
    const choices = screen.getAllByRole("button", { name: "Garder l’ancien" });
    expect(choices[0]).toHaveAttribute("aria-pressed", "true");
    expect(choices[1]).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByLabelText("Sélectionner la ligne 3"));
    fireEvent.click(screen.getByRole("button", { name: "Remplacer les anciens (2)" }));
    screen.getAllByRole("button", { name: "Remplacer par le nouveau" }).forEach(button => expect(button).toHaveAttribute("aria-pressed", "true"));
  });

  it("uses the saved column mapping for the next paste", async () => {
    const custom = text.replace("NIF", "Identifiant personnel");
    const table = parsePastedContractTable(custom);
    const mapping = inferImportMapping(table.headers); mapping[0] = "nif";
    await saveImportMapping("w", "u", table.headers, mapping);
    await renderModal(<ContractsImportModal {...props} />); await paste(custom);
    expect(screen.getByLabelText("NIF, ligne 2")).toHaveValue("123-456-789-0");
    expect(screen.getByRole("button", { name: "Importer 2 contrat(s)" })).toBeEnabled();
  });

  it("offers saved batches for undo and resets the cancelled row for a fresh import", async () => {
    const table = parsePastedContractTable(text); const mapping = inferImportMapping(table.headers);
    const rows = buildImportEditableRows(table, mapping); rows[0].importedContractId = "saved";
    await saveContractImportDraft("w", "u", { clipboardText: text, mapping, editableRows: rows, selectedRowIds: rows.map(row => row.id), bulkField: "assignment", bulkValue: "", selectedDossierId: "", responsibleUserId: "u", batchId: "batch" });
    await recordImportEntry("w", "u", "batch", rows[0].contractId!, { after: { id: "saved", firstName: "Jean", lastName: "Louis" } as Contract });
    mocks.undo.mockImplementation(async () => {
      await recordImportEntry("w", "u", "batch", rows[0].contractId!, { undone: true });
      return { undoneRowIds: [rows[0].contractId], errors: [] };
    });
    await renderModal(<ContractsImportModal {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Annuler le lot" }));
    await waitFor(() => expect(screen.getByLabelText("NIF, ligne 2")).toBeEnabled());
    expect(mocks.undo).toHaveBeenCalledWith({ workspaceId: "w", userId: "u", batchId: "batch" });
    const restored = (await loadContractImportDraft("w", "u"))?.editableRows[0];
    expect(restored?.importedContractId).toBeUndefined();
    expect(restored?.contractId).not.toBe(rows[0].contractId);
  });

  it("collapses the source, exposes counted filters and hides bulk actions without a selection", async () => {
    await renderModal(<ContractsImportModal {...props} />); await paste();
    expect(document.querySelector("details.import-source")).not.toHaveAttribute("open");
    expect(screen.getByRole("button", { name: "Toutes 2" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByLabelText("Sélectionner toutes les lignes importées"));
    expect(screen.queryByRole("button", { name: "Appliquer à la sélection" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Importées 0" }));
    expect(screen.getByText("Aucune ligne")).toBeInTheDocument();
  });

  it("restores an old value in the side panel without changing row selection", async () => {
    mocks.applicants = [{ id: "123-456-789-0", workspaceId: "w", nif: "123-456-789-0", firstName: "Jean", lastName: "Louis", gender: "Homme", address: "Delmas", createdAt: "2025-01-01", updatedAt: "2025-01-01" }];
    await renderModal(<ContractsImportModal {...props} />); await paste();
    fireEvent.change(screen.getByLabelText("Adresse (optionnelle), ligne 2"), { target: { value: "Jacmel" } });
    fireEvent.click(screen.getByRole("button", { name: "Différences 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Voir les différences de la ligne 2" }));
    expect(screen.getByRole("complementary", { name: "Différences de la ligne 2" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reprendre l’ancienne valeur : Adresse (optionnelle), ligne 2" }));
    expect(screen.getByText("Aucune différence")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Toutes 2" }));
    expect(screen.getByLabelText("Adresse (optionnelle), ligne 2")).toHaveValue("Delmas");
    expect(screen.getByLabelText("Sélectionner la ligne 2")).toBeChecked();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("applies the header checkbox to filtered rows without changing hidden selections", async () => {
    await renderModal(<ContractsImportModal {...props} />); await paste(text.replace("1234567891", "123"));
    fireEvent.click(screen.getByRole("button", { name: "Erreurs 1" }));
    fireEvent.click(screen.getByLabelText("Sélectionner toutes les lignes importées"));
    fireEvent.click(screen.getByRole("button", { name: "Toutes 2" }));
    expect(screen.getByLabelText("Sélectionner la ligne 2")).toBeChecked();
    expect(screen.getByLabelText("Sélectionner la ligne 3")).not.toBeChecked();
  });

});
it("warns on out-of-mandate imports without treating them as invalid rows", async () => {
  mocks.registry = { currentMinisterId: LEGACY_MINISTER.id, ministers: [{ ...LEGACY_MINISTER, mandateStartDate: "2027-01-01" }] };
  await renderModal(<ContractsImportModal {...props} />); await paste();
  expect(screen.getAllByRole("alert").filter(node => node.textContent?.includes("hors du mandat"))).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Importer 2 contrat(s)" })).toBeEnabled();
});
