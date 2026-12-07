import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TasksPage } from "./TasksPage";
import type { PersonalTask } from "../../data/types";
import { getTodayDateInputValue } from "../../lib/contractDateFilters";
import { readTaskDetails, writeTaskDetails } from "./taskDetails";

const createMutateAsync = vi.fn();
const statusMutateAsync = vi.fn();
const editMutateAsync = vi.fn();
const activateTaskSession = vi.fn();
let mockTasks: PersonalTask[] = [];
let mockTaskSessionToken: string | undefined = "session-token";
let mockContractSuggestions = [
  {
    id: "contract-1",
    nif: "123-456-789-0",
    personName: "Jean Dupont",
    position: "Comptable",
    fiscalYear: "2025-2026"
  }
];

vi.mock("../auth/auth", () => ({
  useAuth: () => ({
    user: {
      id: "current-user",
      username: "admin",
      name: "Administrateur",
      workspaceId: "workspace",
      role: "admin",
      taskSessionToken: mockTaskSessionToken
    },
    activateTaskSession
  })
}));

vi.mock("./tasksApi", () => ({
  getTaskErrorMessage: (error: unknown) => String(error),
  usePrivateTasks: () => ({
    data: mockTasks,
    error: null,
    isLoading: false,
    isFetching: false,
    refetch: vi.fn()
  }),
  useTaskRecipients: () => ({
    data: [
      { id: "jean-id", username: "jdupont", fullName: "Jean Dupont" },
      { id: "marie-id", username: "marie", fullName: "Marie Noël" }
    ],
    error: null
  }),
  useTaskContractSuggestions: () => ({
    data: mockContractSuggestions,
    isFetching: false
  }),
  useCreatePrivateTask: () => ({
    isPending: false,
    mutateAsync: createMutateAsync
  }),
  useEditPrivateTask: () => ({ isPending: false, mutateAsync: editMutateAsync }),
  useSetTaskStatus: () => ({
    isPending: false,
    mutateAsync: statusMutateAsync
  }),
  useDeletePrivateTask: () => ({
    isPending: false,
    mutateAsync: vi.fn()
  })
}));

describe("TasksPage", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    window.history.replaceState(null, "", "/app/taches");
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
    editMutateAsync.mockReset();
    editMutateAsync.mockResolvedValue(true);
    mockTasks = [];
    mockTaskSessionToken = "session-token";
    mockContractSuggestions = [
      {
        id: "contract-1",
        nif: "123-456-789-0",
        personName: "Jean Dupont",
        position: "Comptable",
        fiscalYear: "2025-2026"
      }
    ];
    createMutateAsync.mockReset();
    createMutateAsync.mockResolvedValue("task-id");
    statusMutateAsync.mockReset();
    statusMutateAsync.mockResolvedValue(true);
    activateTaskSession.mockReset();
    activateTaskSession.mockResolvedValue({ success: true });
  });

  it("activates an older session without logging the user out", async () => {
    mockTaskSessionToken = undefined;
    activateTaskSession.mockImplementation(async () => {
      mockTaskSessionToken = "new-private-session";
      return { success: true };
    });

    const { rerender } = render(<TasksPage />);

    const password = screen.getByLabelText("Mot de passe");
    fireEvent.change(password, { target: { value: "secret" } });
    fireEvent.click(
      screen.getByRole("button", { name: "lock_open Activer mes tâches" })
    );

    await waitFor(() => {
      expect(activateTaskSession).toHaveBeenCalledWith("secret");
    });

    rerender(<TasksPage />);
    expect(
      screen.queryByRole("heading", { name: "Activez votre liste privée" })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nouvelle tâche" })).toBeEnabled();
  });

  it("shows other users after @ and transmits to the selected account", async () => {
    render(<TasksPage />);

    fireEvent.click(screen.getByRole("button", { name: "Nouvelle tâche" }));
    const composer = screen.getByRole("textbox", {
      name: "Description de la tâche"
    });
    fireEvent.change(composer, {
      target: { value: "Préparer le rapport @je", selectionStart: 23 }
    });

    expect(screen.getByRole("listbox", { name: "Utilisateurs" })).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("option", { name: "Jean Dupont @jdupont" })
    );

    expect(screen.getByText("Jean Dupont", { selector: ".task-recipient-state strong" }))
      .toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Transmettre" }));

    await waitFor(() => {
      expect(createMutateAsync).toHaveBeenCalledWith({
        content: "Préparer le rapport @jdupont",
        assigneeId: "jean-id"
      });
    });
  });

  it("keeps a task private when no account is tagged", async () => {
    render(<TasksPage />);

    fireEvent.click(screen.getByRole("button", { name: "Nouvelle tâche" }));
    const composer = screen.getByRole("textbox", {
      name: "Description de la tâche"
    });
    fireEvent.change(composer, {
      target: { value: "Relire le dossier", selectionStart: 16 }
    });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));

    await waitFor(() => {
      expect(createMutateAsync).toHaveBeenCalledWith({
        content: "Relire le dossier",
        assigneeId: null
      });
    });
  });

  it("saves the specific contract selected from the NIF suggestions", async () => {
    render(<TasksPage />);

    fireEvent.click(screen.getByRole("button", { name: "Nouvelle tâche" }));
    const composer = screen.getByRole("textbox", {
      name: "Description de la tâche"
    });
    fireEvent.change(composer, {
      target: { value: "Vérifier #123", selectionStart: 13 }
    });

    expect(screen.getByRole("listbox", { name: "Contrats par NIF" }))
      .toBeInTheDocument();
    fireEvent.click(screen.getByText("#123-456-789-0"));

    expect(composer).toHaveValue("Vérifier #123-456-789-0 ");
    expect(
      screen.getByText("#123-456-789-0", {
        selector: ".task-contract-state strong"
      })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    await waitFor(() => expect(createMutateAsync).toHaveBeenCalledTimes(1));
    expect(readTaskDetails(createMutateAsync.mock.calls[0][0].notes).contracts)
      .toEqual([{ id: "contract-1", nif: "123-456-789-0" }]);
  });

  it("shows overdue and today's open tasks across stages in both views", () => {
    const today = getTodayDateInputValue();
    function task(content: string, status: PersonalTask["status"], due: string): PersonalTask {
      return { id: content, content, status, notes: writeTaskDetails(content, "", [], due, []),
        completed: status === "done", completedAt: null, createdAt: "2025-01-01", updatedAt: "2025-01-01",
        createdBy: "current-user", createdByName: "Admin", createdByUsername: "admin" };
    }
    mockTasks = [task("Appeler", "todo", today), task("Relancer", "in_progress", "2000-01-01"),
      task("Signer", "todo", "2099-01-01"), task("Archiver", "done", today), task("Classer", "todo", "")];
    render(<TasksPage />);
    fireEvent.click(screen.getByRole("button", { name: "À traiter aujourd’hui" }));
    function expectDueTasks() {
      expect(screen.getAllByRole("article")).toHaveLength(2);
      expect(screen.getByRole("article", { name: "Tâche : Appeler" })).toHaveTextContent("aujourd’hui");
      expect(screen.getByRole("article", { name: "Tâche : Relancer" })).toHaveTextContent("En retard");
    }
    expectDueTasks();
    fireEvent.click(screen.getByRole("button", { name: "Liste" }));
    expectDueTasks();
    fireEvent.click(screen.getByRole("button", { name: "À traiter aujourd’hui" }));
    expect(screen.getAllByRole("article")).toHaveLength(5);
  });

  it("moves a task to En cours by dragging it in the Kanban", async () => {
    mockTasks = [
      {
        id: "task-1",
        content: "Préparer les contrats",
        status: "todo",
        completed: false,
        completedAt: null,
        createdAt: "2026-07-29T12:00:00.000Z",
        updatedAt: "2026-07-29T12:00:00.000Z",
        createdBy: "current-user",
        createdByName: "Administrateur",
        createdByUsername: "admin"
      }
    ];
    render(<TasksPage />);

    expect(screen.getByRole("button", { name: "Tableau" })).toHaveAttribute("aria-pressed", "true");

    const card = screen.getByLabelText("Tâche : Préparer les contrats");
    const inProgressColumn = screen.getByLabelText("Colonne En cours");
    const dataTransfer = {
      effectAllowed: "move",
      dropEffect: "move",
      setData: vi.fn(),
      getData: vi.fn(() => "task-1")
    };

    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.dragOver(inProgressColumn, { dataTransfer });
    fireEvent.drop(inProgressColumn, { dataTransfer });

    await waitFor(() => {
      expect(statusMutateAsync).toHaveBeenCalledWith({
        taskId: "task-1",
        status: "in_progress"
      });
    });
  });
  it("creates independent notes without a task status", async () => {
    render(<TasksPage />);
    fireEvent.click(screen.getByRole("link", { name: /^Notes/ }));
    fireEvent.click(screen.getByRole("button", { name: "Nouvelle note" }));
    expect(screen.queryByRole("textbox", { name: "Titre" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "Points à retenir" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(createMutateAsync).toHaveBeenCalledWith({ content: "Points à retenir", notes: "Points à retenir", kind: "note", assigneeId: null }));
  });

  it("keeps notes out of the task list and edits them independently", async () => {
    mockTasks = [{ id: "note-1", kind: "note", content: "Réunion", notes: "Avant", status: "todo", completed: false, completedAt: null, createdAt: "2026-10-06T12:00:00Z", updatedAt: "2026-10-06T12:00:00Z", createdBy: "current-user", createdByName: "Admin", createdByUsername: "admin" }];
    render(<TasksPage />);
    expect(screen.queryByRole("button", { name: /Réunion.*Avant/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: /^Notes/ }));
    fireEvent.click(screen.getByRole("button", { name: /Réunion.*Avant/ }));
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("Réunion\n\nAvant");
    fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value: "Réunion de suivi\n\nAvant" } });
    fireEvent.click(screen.getByRole("button", { name: "Liste à cocher" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Élément 1" }), { target: { value: "Préparer le compte rendu" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(editMutateAsync).toHaveBeenCalledWith({
      taskId: "note-1", content: "Réunion de suivi", notes: "Réunion de suivi\n\nAvant\n\n- [ ] Préparer le compte rendu"
    }));
  });

  it("edits task content without showing a note field", async () => {
    mockTasks = [{ id: "task-1", content: "Avant", status: "todo", completed: false, completedAt: null, createdAt: "2026-10-06T12:00:00Z", updatedAt: "2026-10-06T12:00:00Z", createdBy: "current-user", createdByName: "Admin", createdByUsername: "admin" }];
    render(<TasksPage />);
    fireEvent.click(screen.getByRole("button", { name: "Avant" }));
    expect(screen.queryByRole("textbox", { name: "Notes" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Tâche" }), { target: { value: "Après" } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(editMutateAsync).toHaveBeenCalledWith({ taskId: "task-1", content: "Après", notes: "" }));
  });

});
