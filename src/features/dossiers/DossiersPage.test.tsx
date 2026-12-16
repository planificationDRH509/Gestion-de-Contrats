import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Dossier } from "../../data/types";
import { DossiersPage } from "./DossiersPage";

const root: Dossier = {
  id: "p", name: "Nord", workspaceId: "w", createdBy: "me", status: "active", priority: "urgence",
  isEphemeral: false, contractTargetCount: 11, createdAt: "2019-01-01", updatedAt: "2020-01-01",
  defaultDurationMonths: 6, focalPoint: "Marie", roadmapSheetNumber: "123", comment: "À revoir"
};
const child = { ...root, id: "c", name: "Service", parentId: root.id, color: "#4059ce" };
const folders: Dossier[] = [
  root, child, { ...root, id: "old", name: "Clôturé", status: "classified" },
  { ...root, id: "other", name: "Ouest", deadlineDate: "2027-01-02", createdBy: "colleague" },
  { ...root, id: "deleted", name: "Supprimé", deletedAt: "2020-01-01" },
  { ...root, id: "foreign", name: "Autre espace", workspaceId: "other" }
];

const create = vi.fn(), update = vi.fn(), remove = vi.fn();
let account: string, workspaceId: string, canEdit: boolean, metricsError: boolean;
let entries: Dossier[];
vi.mock("../auth/auth", () => ({ useAuth: () => ({ user: { id: account, name: "Marie Jean", workspaceId }, can: () => canEdit }) }));
vi.mock("../auth/usersApi", () => ({ useAppUsers: () => ({ data: [
  { id: "me", fullName: "Marie Jean", username: "marie" },
  { id: "colleague", fullName: "Ana Noël", username: "ana" },
  { id: "second", fullName: "Ana Noël", username: "ana2" },
  { id: "outside", fullName: "Autre espace", username: "outside" }
] }) }));
vi.mock("./DossierContracts", () => ({ DossierContracts: () => null }));
vi.mock("./dossiersApi", () => ({
  useRoadmapPages: () => ({}),
  useDossiersList: () => ({ data: entries }),
  useDossierContractMetrics: () => ({ isError: metricsError, data: {
    p: { assignedCount: 4, doneCount: 3 }, c: { assignedCount: 1, doneCount: 1 }
  } }),
  useCreateDossier: () => ({ mutateAsync: create }),
  useUpdateDossier: () => ({ mutateAsync: update }),
  useDeleteDossier: () => ({ mutateAsync: remove })
}));
function mount(path = "/app/dossiers") {
  return render(<MemoryRouter initialEntries={[path]}><DossiersPage /></MemoryRouter>);
}
const button = (name: string) => screen.getByRole("button", { name });
const book = () => within(screen.getByRole("region", { name: "Liste des dossiers" }));
beforeEach(() => {
  account = "me";
  workspaceId = "w";
  canEdit = true;
  metricsError = false;
  entries = folders;
  localStorage.clear();
  vi.resetAllMocks();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterEach(cleanup);

it("shows details only on selection and returns to the same filtered results on close", async () => {
  const user = userEvent.setup();
  mount();
  const detail = () => screen.queryByRole("region", { name: "Dossier ouvert" });
  expect(detail()).toBeNull();
  await user.click(book().getByLabelText("Ajouter aux favoris · Service"));
  expect(detail()).toBeNull();
  await user.type(screen.getByRole("searchbox"), "service");
  expect(detail()).toBeNull();
  await user.click(button("Ouvrir Nord / Service"));
  expect(detail()).toBeVisible();
  await user.click(button("Fermer le dossier"));
  expect(detail()).toBeNull();
  expect(screen.getByRole("searchbox")).toHaveValue("service");
  expect(button("Ouvrir Nord / Service")).toHaveAttribute("aria-pressed", "false");
  expect(creatorButton("Mes dossiers")).toHaveAttribute("aria-pressed", "true");
});

it("keeps legacy and empty folders visible, with direct counts and stable branches after sorting", async () => {
  const user = userEvent.setup();
  mount();
  await user.click(creatorButton("Tous les dossiers"));
  expect(book().getAllByRole("button", { name: /^Ouvrir / })).toHaveLength(3);
  await user.selectOptions(screen.getByLabelText("Trier les dossiers"), "deadline");
  expect(book().getAllByRole("button", { name: /^Ouvrir / })[0]).toHaveAccessibleName("Ouvrir Ouest");
  expect(screen.queryByRole("progressbar")).toBeNull();
  await user.click(button("Ouvrir Nord / Service"));
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  await user.click(within(screen.getByRole("navigation", { name: "Dossiers parents" })).getByRole("button"));
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "75");
  await user.type(screen.getByRole("searchbox"), "cloture");
  expect(button("Ouvrir Clôturé")).toBeVisible();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(update).not.toHaveBeenCalled();
});

it("stores stars locally by account, independently of permissions and shared records", async () => {
  canEdit = false;
  const user = userEvent.setup();
  const page = mount();
  await user.click(book().getByLabelText("Ajouter aux favoris · Service"));
  await user.click(button("Ouvrir Nord / Service"));
  expect(screen.queryByRole("button", { name: /Nouveau/ })).toBeNull();
  const actions = button("Actions du dossier");
  await user.click(actions);
  expect(screen.queryByRole("button", { name: "Modifier" })).toBeNull();
  await user.click(button("Fermer"));
  expect(actions).toHaveFocus();
  page.unmount();
  account = "colleague";
  const otherPage = mount();
  expect(book().queryByText("Favoris")).toBeNull();
  otherPage.unmount();
  account = "me";
  mount();
  expect(book().getByLabelText("Retirer des favoris · Service")).toBeVisible();
  expect(update).not.toHaveBeenCalled();
});

it("allows creation from an empty workspace and keeps input if saving fails", async () => {
  entries = [];
  create.mockRejectedValueOnce(new Error("Écriture impossible"));
  mount();
  const user = userEvent.setup();
  await user.click(button("Nouveau dossier"));
  const input = screen.getByLabelText("Nom du dossier");
  expect(input).toHaveFocus();
  await user.type(input, "Santé");
  await user.click(screen.getByLabelText("Émeraude"));
  await user.click(button("Créer le dossier"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Écriture impossible");
  expect(input).toHaveValue("Santé");
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: "Santé", parentId: null, color: "#087b71" }));
  create.mockImplementationOnce(async data => {
    const saved = { ...root, ...data, id: "new" };
    entries = [saved];
    return saved;
  });
  await user.click(button("Créer le dossier"));
  expect(button("Ouvrir Santé")).toHaveAttribute("aria-pressed", "true");
  expect(within(screen.getByRole("region", { name: "Dossier ouvert" })).getByRole("heading", { name: "Santé" })).toBeVisible();
});

it("opens the new folder even when searching another creator's folders", async () => {
  const user = userEvent.setup();
  mount();
  await user.click(creatorButton("Par utilisateur"));
  await user.click(button("Ana Noël"));
  await user.type(screen.getByRole("searchbox"), "Ouest");
  await user.click(button("Nouveau dossier"));
  await user.type(screen.getByLabelText("Nom du dossier"), "Direction");
  create.mockImplementationOnce(async data => {
    const saved = { ...root, ...data, id: "new" };
    entries = [...folders, saved];
    return saved;
  });
  await user.click(button("Créer le dossier"));
  expect(button("Ouvrir Direction")).toHaveAttribute("aria-pressed", "true");
  expect(creatorButton("Mes dossiers")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("searchbox")).toHaveValue("");
});

it("refuses duplicates and preserves planning fields, color and the original parent on rename", async () => {
  mount("/app/dossiers?dossier=c");
  const user = userEvent.setup();
  update.mockResolvedValue({ ...child, name: "Direction" });
  await user.click(button("Actions du dossier"));
  await user.click(button("Modifier"));
  const input = screen.getByLabelText("Nom du dossier");
  await user.clear(input);
  await user.type(input, " nord ");
  await user.click(button("Enregistrer"));
  expect(screen.getByRole("alert")).toHaveTextContent("existe déjà");
  expect(update).not.toHaveBeenCalled();
  await user.clear(input);
  await user.type(input, "Direction");
  await user.click(button("Enregistrer"));
  expect(update).toHaveBeenCalledWith(expect.objectContaining({
    id: "c", name: "Direction", defaultDurationMonths: 6, focalPoint: "Marie",
    roadmapSheetNumber: "123", contractTargetCount: 11, priority: "urgence"
  }));
  expect(update.mock.calls[0][0]).not.toHaveProperty("comment");
  expect(update.mock.calls[0][0]).not.toHaveProperty("parentId");
  expect(update.mock.calls[0][0]).not.toHaveProperty("color");
});

it("changes the status of one dossier only and never deletes a parent", async () => {
  mount();
  const user = userEvent.setup();
  await user.click(button("Ouvrir Nord"));
  await user.click(button("Actions du dossier"));
  expect(screen.queryByRole("button", { name: "Supprimer le dossier" })).toBeNull();
  update.mockImplementation(async ({ id, status }) => {
    entries = entries.map(d => d.id === id ? { ...d, status } : d);
    return entries.find(d => d.id === id);
  });
  await user.click(button("Classer"));
  expect(update).toHaveBeenCalledWith({ id: "p", workspaceId: "w", status: "classified" });
  await user.click(button("Ouvrir Clôturé"));
  await user.click(button("Actions du dossier"));
  await user.click(button("Rouvrir"));
  expect(update).toHaveBeenLastCalledWith({ id: "old", workspaceId: "w", status: "active" });
  await user.click(button("Ouvrir Nord / Service"));
  await user.click(button("Actions du dossier"));
  await user.click(button("Supprimer le dossier"));
  expect(remove).not.toHaveBeenCalled();
  await user.click(button("Supprimer"));
  expect(remove).toHaveBeenCalledWith({ id: "c", workspaceId: "w" });
});

it("distinguishes missing metrics from zero contracts", () => {
  metricsError = true;
  mount("/app/dossiers?dossier=p");
  expect(screen.getByRole("alert")).toHaveTextContent("Suivi indisponible");
  expect(screen.getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");
  expect(screen.queryByText("0 contrat")).toBeNull();
});

const creatorButton = (name: string) => within(screen.getByRole("group", { name: "Filtrer par créateur" }))
  .getByRole("button", { name });

it("filters by each folder's own creator across levels, statuses and search without changing records", async () => {
  const user = userEvent.setup();
  entries = [
    { ...root, createdBy: "colleague" },
    { ...child, createdBy: "me" },
    { ...root, id: "empty", createdBy: "me", name: "Vide" },
    { ...root, id: "old", createdBy: "colleague", name: "Clôturé", status: "classified" },
    { ...root, id: "archive", createdBy: "me", name: "Archives", status: "classified" },
    { ...root, id: "legacy", name: "Ancien", createdBy: null }
  ];
  mount("/app/dossiers?dossier=p");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(creatorButton("Mes dossiers")).toHaveAttribute("aria-pressed", "true");
  expect(creatorButton("Tous les dossiers")).toHaveAttribute("aria-pressed", "false");
  expect(creatorButton("Par utilisateur")).toHaveAttribute("aria-pressed", "false");
  expect(book().getAllByRole("button", { name: /^Ouvrir / })).toHaveLength(2);
  expect(button("Ouvrir Vide")).toBeVisible();
  expect(button("Ouvrir Nord / Service")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Ouvrir Nord" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Dossier ouvert" })).toBeNull();
  await user.click(button("Ouvrir Nord / Service"));
  expect(within(screen.getByRole("navigation", { name: "Dossiers parents" })).queryByRole("button")).toBeNull();
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  await user.click(screen.getByRole("button", { name: /Classés/ }));
  expect(button("Ouvrir Archives")).toBeVisible();
  await user.type(screen.getByRole("searchbox"), "cloture");
  expect(screen.getByText("Aucun résultat")).toBeVisible();
  await user.click(creatorButton("Tous les dossiers"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(creatorButton("Tous les dossiers")).toHaveAttribute("aria-pressed", "true");
  expect(button("Ouvrir Clôturé")).toBeVisible();
  await user.click(screen.getByRole("button", { name: /En cours/ }));
  expect(button("Ouvrir Ancien")).toBeVisible();
  expect(create).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});

it("keeps the precise creator choice per account and workspace, including namesakes", async () => {
  const user = userEvent.setup();
  canEdit = false;
  entries = [...folders, { ...root, id: "second-root", createdBy: "second", name: "Sud" },
    { ...root, id: "external", workspaceId: "another", createdBy: "outside" }];
  const first = mount();
  await user.click(creatorButton("Par utilisateur"));
  const dialog = within(screen.getByRole("dialog", { name: "Créateur du dossier" }));
  expect(dialog.queryByText("Autre espace")).toBeNull();
  await user.type(dialog.getByRole("searchbox"), "noel");
  expect(dialog.getByRole("button", { name: "Ana Noël (@ana)" })).toBeVisible();
  await user.click(dialog.getByRole("button", { name: "Ana Noël (@ana2)" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(creatorButton("Par utilisateur")).toHaveAttribute("aria-pressed", "true");
  expect(creatorButton("Par utilisateur")).toHaveTextContent("Ana Noël (@ana2)");
  expect(book().getAllByRole("button", { name: /^Ouvrir / })).toHaveLength(1);
  expect(button("Ouvrir Sud")).toBeVisible();
  first.unmount();

  account = "colleague";
  const second = mount();
  expect(creatorButton("Mes dossiers")).toHaveAttribute("aria-pressed", "true");
  await user.click(creatorButton("Mes dossiers"));
  expect(button("Ouvrir Ouest")).toBeVisible();
  second.unmount();

  account = "me";
  workspaceId = "another";
  const different = mount();
  expect(creatorButton("Mes dossiers")).toHaveAttribute("aria-pressed", "true");
  different.unmount();

  workspaceId = "w";
  const restored = mount();
  expect(creatorButton("Par utilisateur")).toHaveAttribute("aria-pressed", "true");
  expect(creatorButton("Par utilisateur")).toHaveTextContent("Ana Noël (@ana2)");
  await user.click(button("Ouvrir Sud"));
  await user.click(creatorButton("Tous les dossiers"));
  expect(screen.getByRole("heading", { name: "Sud" })).toBeVisible();
  restored.unmount();
  const reset = mount();
  expect(creatorButton("Tous les dossiers")).toHaveAttribute("aria-pressed", "true");
  reset.unmount();

  account = "colleague";
  mount();
  expect(creatorButton("Mes dossiers")).toHaveAttribute("aria-pressed", "true");
  expect(button("Ouvrir Ouest")).toBeVisible();
});

it("hides children by other creators without bypassing deletion and duplicate checks", async () => {
  const user = userEvent.setup();
  entries = [{ ...root, createdBy: "me" }, { ...child, createdBy: "colleague" }];
  mount();
  await user.click(creatorButton("Mes dossiers"));
  await user.click(button("Ouvrir Nord"));
  expect(screen.queryByText("Sous-dossiers")).toBeNull();
  await user.click(button("Actions du dossier"));
  expect(screen.queryByRole("button", { name: "Supprimer le dossier" })).toBeNull();
  await user.click(button("Fermer"));
  await user.click(button("Nouveau dossier"));
  await user.type(screen.getByLabelText("Nom du dossier"), "Service");
  await user.click(button("Créer le dossier"));
  expect(screen.getByRole("alert")).toHaveTextContent("existe déjà");
  expect(create).not.toHaveBeenCalled();
});

it("appends a signed dossier comment while preserving the original note", async () => {
  mount("/app/dossiers?dossier=c");
  const user = userEvent.setup();
  update.mockResolvedValue(child);
  await user.click(button("Actions du dossier"));
  await user.click(button("Modifier"));
  await user.type(screen.getByRole("textbox", { name: "Commentaire" }), "Relancer");
  await user.click(button("Enregistrer"));
  expect(JSON.parse(update.mock.calls[0][0].comment)).toMatchObject([
    { text: "À revoir", authorId: null }, { text: "Relancer", authorId: "me", authorName: "Marie Jean" }
  ]);
});
