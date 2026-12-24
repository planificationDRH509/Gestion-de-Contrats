import { isSupabaseRestricted, useSupabaseRestriction } from "../../data/supabase/serviceRestriction";
import { useSessionState } from "../../lib/navigationState";
import { AnimatedCount, ResultRows } from "../../app/ui/resultMotion";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent
} from "react";
import { MyCommentsSection } from "./MyCommentsSection";
import { ImportReportsSection } from "./ImportReportsSection";
import { useAuth } from "../auth/auth";
import { Link } from "react-router-dom";
import { getTodayDateInputValue } from "../../lib/contractDateFilters";
import { readTaskDetails, writeTaskDetails, type TaskContractRef } from "./taskDetails";
import { ChecklistEditor, TaskChecklist } from "./TaskChecklistFields";
import { readChecklist, writeChecklist, type ChecklistChange, type ChecklistItem } from "./taskChecklist";
import type {
  PersonalTask,
  TaskRecipient,
  TaskStatus
} from "../../data/types";
import {
  filterTaskRecipients,
  findActiveContractTag,
  findActiveMention,
  extractContractTags,
  contractTagMatches,
  normalizeContractNif,
  insertContractTag,
  insertRecipientMention,
  type ActiveContractTag,
  type ActiveMention
} from "./taskMentions";
import {
  getTaskErrorMessage,
  type TaskContractSuggestion,
  useCreatePrivateTask,
  useDeletePrivateTask,
  useEditPrivateTask,
  usePrivateTasks,
  useSetTaskStatus,
  useTaskContractSuggestions,
  useTaskRecipients
} from "./tasksApi";

function sectionFromHash() {
  if (window.location.hash === "#commentaires-heading") return "comments";
  if (window.location.hash === "#rapports-heading") return "reports";
  return window.location.hash === "#notes-heading" ? "notes" : "tasks";
}

type TaskFilter = "all" | TaskStatus;
type TaskView = "list" | "kanban";

const TASK_COLUMNS: Array<{
  status: TaskStatus;
  label: string;
}> = [
  { status: "todo", label: "À faire" },
  { status: "in_progress", label: "En cours" },
  { status: "done", label: "Terminées" }
];

const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "À faire",
  in_progress: "En cours",
  done: "Terminée"
};

const taskDateFormatter = new Intl.DateTimeFormat("fr-HT", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit"
});

function noteText(note: PersonalTask, body: string) {
  if (!body) return note.content;
  return body.startsWith(note.content) ? body : `${note.content}\n\n${body}`;
}

function creationNotice(recipient: TaskRecipient | null, queued: boolean) {
  if (queued && (!navigator.onLine || isSupabaseRestricted())) {
    return recipient
      ? `Tâche enregistrée hors ligne. Elle sera transmise à ${recipient.fullName} à la reconnexion.`
      : "Tâche enregistrée hors ligne. Elle sera synchronisée à la reconnexion.";
  }
  if (!recipient) return "Tâche ajoutée à votre liste privée.";
  return queued
    ? `Envoi à ${recipient.fullName} en attente de synchronisation.`
    : `Tâche transmise à ${recipient.fullName}.`;
}

export function TasksPage() {
  const { user, activateTaskSession } = useAuth();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const tasksQuery = usePrivateTasks();
  const recipientsQuery = useTaskRecipients();
  const createTask = useCreatePrivateTask();
  const setStatus = useSetTaskStatus();
  const deleteTask = useDeletePrivateTask();
  const editTask = useEditPrivateTask();
  const [editingTask, setEditingTask] = useSessionState<PersonalTask | null>("TasksPage.editingTask", null);
  const [editContent, setEditContent] = useSessionState("TasksPage.editContent", "");
  const [editNotes, setEditNotes] = useSessionState("TasksPage.editNotes", "");
  const [editItems, setEditItems] = useSessionState<ChecklistItem[]>("TasksPage.editItems", []);
  const [draftItems, setDraftItems] = useSessionState<ChecklistItem[]>("TasksPage.draftItems", []);
  const [draftDueDate, setDraftDueDate] = useSessionState("TasksPage.draftDueDate", "");
  const [editDueDate, setEditDueDate] = useSessionState("TasksPage.editDueDate", "");
  const [draftContracts, setDraftContracts] = useSessionState<TaskContractRef[]>("TasksPage.draftContracts", []);
  const [pendingCheck, setPendingCheck] = useState<(ChecklistChange & { taskId: string }) | null>(null);
  const [search, setSearch] = useSessionState("TasksPage.search", "");
  const [noteSearch, setNoteSearch] = useSessionState("TasksPage.noteSearch", "");
  const [newNote, setNewNote] = useSessionState("TasksPage.newNote", false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const composerRef = useRef<HTMLDialogElement>(null);
  const [section, setSection] = useSessionState("TasksPage.section", sectionFromHash);
  const [composing, setComposing] = useSessionState("TasksPage.composing", false);
  useEffect(() => {
    if (window.location.hash) setSection(sectionFromHash());
    if (composing && user?.taskSessionToken && !composerRef.current?.open) composerRef.current?.showModal();
  }, [composing, setSection, user?.taskSessionToken]);
  const [editorError, setEditorError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.taskSessionToken && (editingTask || newNote) && !dialogRef.current?.open) dialogRef.current?.showModal();
  }, [editingTask, newNote, user?.taskSessionToken]);

  const isNoteEditor = newNote || editingTask?.kind === "note";
  const editorText = isNoteEditor ? editNotes : editContent;
  const canSaveEdit = Boolean(editorText.trim() || editItems.some(item => item.label.trim()));

  function closeEditor() {
    if (editTask.isPending || createTask.isPending) return;
    const original = readChecklist(editingTask?.notes);
    const originalText = isNoteEditor && editingTask ? noteText(editingTask, original.body) : editingTask?.content ?? "";
    const changed = editorText !== originalText || writeChecklist("", original.items) !== writeChecklist("", editItems)
      || (!isNoteEditor && editDueDate !== readTaskDetails(editingTask?.notes).dueDate);
    if (changed && !window.confirm("Abandonner les modifications ?")) return;
    dialogRef.current?.close();
    setNewNote(false);
    setEditingTask(null);
  }

  function openEditor(task: PersonalTask) {
    setEditorError(null);
    setNewNote(false);
    setEditingTask(task);
    const details = readTaskDetails(task.notes);
    const { body, items } = task.kind === "note" ? readChecklist(task.notes) : details;
    setEditDueDate(details.dueDate);
    setEditItems(items);
    setEditContent(task.content);
    setEditNotes(task.kind === "note" ? noteText(task, body) : body);
    dialogRef.current?.showModal();
  }

  function openCreate() {
    setEditorError(null);
    if (section === "tasks") {
      setComposing(true);
      composerRef.current?.showModal();
      textareaRef.current?.focus();
    } else {
      setNewNote(true);
      setEditingTask(null);
      setEditNotes("");
      setEditItems([]);
      dialogRef.current?.showModal();
    }
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if ((!editingTask && !newNote) || !canSaveEdit || editTask.isPending || createTask.isPending) return;
    setEditorError(null);
    const text = editorText.trim() || "Liste à cocher";
    const content = isNoteEditor ? text.split("\n")[0].slice(0, 1000) : text;
    const notes = isNoteEditor ? writeChecklist(text, editItems)
      : writeTaskDetails(content, editNotes, editItems, editDueDate, readTaskDetails(editingTask?.notes).contracts);
    if (notes.length > 10000) {
      setEditorError("Le texte et les éléments à cocher dépassent la limite de 10 000 caractères.");
      return;
    }
    try {
      if (newNote) {
        await createTask.mutateAsync({ content, notes, kind: "note", assigneeId: null });
      } else if (editingTask) {
        await editTask.mutateAsync({ taskId: editingTask.id, content, notes });
      }
      dialogRef.current?.close();
      setNewNote(false);
      setEditingTask(null);
    } catch (error) { setEditorError(getTaskErrorMessage(error)); }
  }

  const [draft, setDraft] = useSessionState("TasksPage.draft", "");
  const canCreateTask = Boolean(draft.trim() || draftItems.some(item => item.label.trim()));
  const [recipient, setRecipient] = useSessionState<TaskRecipient | null>("TasksPage.recipient", null);
  const [activeMention, setActiveMention] = useState<ActiveMention | null>(null);
  const [activeContractTag, setActiveContractTag] = useState<ActiveContractTag | null>(null);
  const [selectedContract, setSelectedContract] = useSessionState<TaskContractSuggestion | null>("TasksPage.selectedContract", null);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [filter, setFilter] = useSessionState<TaskFilter>("TasksPage.filter", "all");
  const [dueOnly, setDueOnly] = useSessionState("TasksPage.dueOnly", false);
  const [today, setToday] = useState(() => getTodayDateInputValue());
  const [view, setView] = useSessionState<TaskView>("TasksPage.view", "kanban");
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragTargetStatus, setDragTargetStatus] = useState<TaskStatus | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [sessionPassword, setSessionPassword] = useState("");
  const [sessionActivationError, setSessionActivationError] = useState<string | null>(null);
  const [isActivatingSession, setIsActivatingSession] = useState(false);
  const [connected, setIsOnline] = useState(() => navigator.onLine);
  const restricted = useSupabaseRestriction();
  const isOnline = connected && !restricted;

  const recipients = recipientsQuery.data ?? [];
  const suggestions = useMemo(
    () => filterTaskRecipients(recipients, activeMention?.query ?? "").slice(0, 6),
    [activeMention?.query, recipients]
  );
  const contractSuggestionsQuery = useTaskContractSuggestions(
    activeContractTag?.query ?? null
  );
  const contractSuggestions = contractSuggestionsQuery.data ?? [];
  const allItems = tasksQuery.data ?? [];
  const tasks = allItems.filter(task => task.kind !== "note");
  const detailsByTask = useMemo(() => new Map((tasksQuery.data ?? [])
    .filter(task => task.kind !== "note").map(task => [task.id, readTaskDetails(task.notes)])), [tasksQuery.data]);
  const eligibleTasks = dueOnly ? tasks.filter(task => {
    const due = detailsByTask.get(task.id)?.dueDate;
    return task.status !== "done" && due && due <= today;
  }) : tasks;
  const notes = allItems.filter(task => task.kind === "note");
  const visibleNotes = notes.filter(note => `${note.content} ${note.notes ?? ""}`.toLocaleLowerCase().includes(noteSearch.trim().toLocaleLowerCase()));
  const counts = { all: eligibleTasks.length, todo: 0, in_progress: 0, done: 0 };
  for (const task of eligibleTasks) counts[task.status]++;
  const visibleTasks = eligibleTasks.filter((task) => {
    const details = detailsByTask.get(task.id)!;
    return (view === "kanban" || filter === "all" || task.status === filter)
      && `${task.content} ${details.body} ${details.items.map(item => item.label).join(" ")}`.toLocaleLowerCase().includes(search.toLocaleLowerCase().trim());
  });

  useEffect(() => {
    let timer: number;
    function refreshDay() {
      const now = new Date();
      setToday(getTodayDateInputValue(now));
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      window.clearTimeout(timer);
      timer = window.setTimeout(refreshDay, midnight.getTime() - now.getTime());
    }
    refreshDay();
    window.addEventListener("focus", refreshDay);
    return () => { window.clearTimeout(timer); window.removeEventListener("focus", refreshDay); };
  }, []);

  const sessionUnavailable = !user?.taskSessionToken;
  const isTaskOrNote = section === "tasks" || section === "notes";
  const queryError = tasksQuery.error ?? recipientsQuery.error;
  const isBusy = createTask.isPending || setStatus.isPending || deleteTask.isPending || editTask.isPending || pendingCheck !== null;

  useEffect(() => {
    const onHashChange = () => setSection(sectionFromHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  async function handleTaskSessionActivation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionPassword || isActivatingSession) return;

    setSessionActivationError(null);
    setIsActivatingSession(true);
    try {
      const result = await activateTaskSession(sessionPassword);
      if (!result.success) {
        setSessionActivationError(result.error ?? "Impossible d’activer la liste privée.");
        return;
      }
      setSessionPassword("");
      setNotice("Votre liste privée est activée.");
      window.setTimeout(() => setNotice(null), 3500);
    } catch {
      setSessionActivationError(
        "Impossible de joindre le serveur. Vérifiez votre connexion puis réessayez."
      );
    } finally {
      setIsActivatingSession(false);
    }
  }

  function updateComposerTokens(value: string, caret: number) {
    const mention = findActiveMention(value, caret);
    const contractTag = findActiveContractTag(value, caret);
    setActiveMention(mention);
    setActiveContractTag(contractTag);
    setHighlightedIndex(0);

    if (recipient && !value.includes(`@${recipient.username}`)) {
      setRecipient(null);
    }
    if (selectedContract || draftContracts.length) {
      const remaining = new Set(extractContractTags(value).map(normalizeContractNif));
      if (selectedContract && !remaining.has(normalizeContractNif(selectedContract.nif))) setSelectedContract(null);
      setDraftContracts(current => current.filter(ref => remaining.has(normalizeContractNif(ref.nif))));
    }
  }

  function selectRecipient(nextRecipient: TaskRecipient) {
    if (!activeMention) return;
    const inserted = insertRecipientMention(draft, activeMention, nextRecipient);
    setDraft(inserted.value);
    setRecipient(nextRecipient);
    setActiveMention(null);

    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(inserted.caret, inserted.caret);
    });
  }

  function selectContract(nextContract: TaskContractSuggestion) {
    if (!activeContractTag) return;
    const inserted = insertContractTag(draft, activeContractTag, nextContract.nif);
    setDraft(inserted.value);
    setSelectedContract(nextContract);
    setDraftContracts(current => [...current.filter(ref => ref.id !== nextContract.id),
      { nif: nextContract.nif, id: nextContract.id }]);
    setActiveContractTag(null);

    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(inserted.caret, inserted.caret);
    });
  }

  function startToken(token: "@" | "#") {
    const field = textareaRef.current;
    if (!field) return;
    const before = draft.slice(0, field.selectionStart);
    const prefix = before && !/\s$/.test(before) ? ` ${token}` : token;
    const caret = before.length + prefix.length;
    const value = before + prefix + draft.slice(field.selectionEnd);
    if (value.length > 1000) return;
    setDraft(value);
    updateComposerTokens(value, caret);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(caret, caret);
    });
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape" && (activeMention || activeContractTag)) {
      event.preventDefault();
      setActiveMention(null);
      setActiveContractTag(null);
      return;
    }
    const activeSuggestions = activeMention
      ? suggestions
      : activeContractTag
        ? contractSuggestions
        : [];

    if ((activeMention || activeContractTag) && activeSuggestions.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setHighlightedIndex((current) => (current + 1) % activeSuggestions.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setHighlightedIndex((current) =>
          (current - 1 + activeSuggestions.length) % activeSuggestions.length
        );
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        if (activeMention) {
          selectRecipient(suggestions[highlightedIndex] ?? suggestions[0]);
        } else {
          selectContract(
            contractSuggestions[highlightedIndex] ?? contractSuggestions[0]
          );
        }
        return;
      }
    }

    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canCreateTask || createTask.isPending) return;
    const content = draft.trim() || "Liste à cocher";
    const notes = writeTaskDetails(content, "", draftItems, draftDueDate, draftContracts);
    if (notes.length > 10000) {
      setEditorError("La liste à cocher dépasse la limite de 10 000 caractères.");
      return;
    }

    setEditorError(null);
    setNotice(null);
    try {
      const result = await createTask.mutateAsync({
        content,
        ...(notes ? { notes } : {}),
        assigneeId: recipient?.id ?? null
      });
      const queued = Boolean(
        result &&
        typeof result === "object" &&
        "queued" in result &&
        result.queued
      );
      setDraft("");
      setDraftItems([]);
      setDraftDueDate("");
      setDraftContracts([]);
      setActiveMention(null);
      setActiveContractTag(null);
      setRecipient(null);
      setSelectedContract(null);
      composerRef.current?.close();
      setNotice(creationNotice(recipient, queued));
      window.setTimeout(() => setNotice(null), 3500);
    } catch (error) {
      setEditorError(getTaskErrorMessage(error));
    }
  }

  async function changeTaskStatus(taskId: string, status: TaskStatus) {
    setActionError(null);
    try {
      await setStatus.mutateAsync({ taskId, status });
    } catch (error) {
      setActionError(getTaskErrorMessage(error));
    }
  }

  async function changeChecklist(taskId: string, change: ChecklistChange) {
    setActionError(null);
    setPendingCheck({ taskId, ...change });
    try {
      await editTask.mutateAsync({ taskId, change });
    } catch (error) {
      setActionError(getTaskErrorMessage(error));
    } finally {
      setPendingCheck(null);
    }
  }

  function handleDragStart(event: DragEvent<HTMLElement>, taskId: string) {
    setDraggedTaskId(taskId);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/task-id", taskId);
  }

  function handleDragEnd() {
    setDraggedTaskId(null);
    setDragTargetStatus(null);
  }

  function handleDrop(event: DragEvent<HTMLElement>, status: TaskStatus) {
    event.preventDefault();
    const taskId = event.dataTransfer.getData("text/task-id") || draggedTaskId;
    const task = tasks.find((item) => item.id === taskId);
    handleDragEnd();
    if (isBusy || !task || task.status === status) return;
    void changeTaskStatus(task.id, status);
  }

  async function removeTask(taskId: string, isNote = false) {
    if (!window.confirm(isNote ? "Supprimer cette note ?" : "Supprimer cette tâche ?")) return;
    setActionError(null);
    try {
      await deleteTask.mutateAsync(taskId);
    } catch (error) {
      setActionError(getTaskErrorMessage(error));
    }
  }

  function renderTask(task: PersonalTask) {
    const received = task.createdBy !== user?.id;
    const done = task.status === "done";
    const details = detailsByTask.get(task.id)!;
    return (
      <article
        key={task.id}
        aria-label={`Tâche : ${task.content}`}
        className={`task-item is-${task.status}${draggedTaskId === task.id ? " is-dragging" : ""}`}
        draggable={view === "kanban" && !isBusy}
        onDragStart={event => handleDragStart(event, task.id)}
        onDragEnd={handleDragEnd}
      >
        {view === "list" && (
          <button type="button" className="task-check" aria-label={done ? "Rouvrir la tâche" : "Terminer la tâche"}
            aria-pressed={done} disabled={isBusy} onClick={() => void changeTaskStatus(task.id, done ? "todo" : "done")}>
            <span className="material-symbols-rounded" aria-hidden="true">{done ? "check_circle" : "radio_button_unchecked"}</span>
          </button>
        )}
        <TaskTitle content={task.content} contracts={details.contracts} disabled={isBusy} onEdit={() => openEditor(task)} />
        <TaskChecklist items={details.items} pending={pendingCheck?.taskId === task.id ? pendingCheck : undefined}
          disabled={isBusy} onChange={change => void changeChecklist(task.id, change)} />
        <div className="task-item-meta">
          <span>
            <span className="material-symbols-rounded" aria-hidden="true">{received ? "forward_to_inbox" : "lock"}</span>
            {received ? `De ${task.createdByName}` : "Personnelle"}
          </span>
          <time dateTime={task.createdAt}>{taskDateFormatter.format(new Date(task.createdAt))}</time>
          {details.dueDate && <time className={`task-due${!done && details.dueDate < today ? " is-overdue" : ""}`} dateTime={details.dueDate}>
            <span className="material-symbols-rounded" aria-hidden="true">event</span>
            {!done && details.dueDate < today ? "En retard · " : "Échéance · "}
            {details.dueDate === today ? "aujourd’hui" : dueFormatter.format(new Date(details.dueDate + "T12:00:00"))}
          </time>}
          {task.id.startsWith("offline-task-") && <span className="task-pending-sync">À synchroniser</span>}
        </div>
        <TaskStatusSelect task={task} disabled={isBusy} onChange={status => void changeTaskStatus(task.id, status)} />
        <button type="button" className="task-icon-button task-remove" title="Supprimer la tâche" aria-label={`Supprimer la tâche ${task.content}`}
          disabled={isBusy} onClick={() => void removeTask(task.id)}>
          <span className="material-symbols-rounded" aria-hidden="true">delete</span>
        </button>
      </article>
    );
  }

  return (
    <div className="page-container tasks-page">
      <header className="tasks-page-header">
        <h1 className="section-title">Mes tâches</h1>
        <div className="tasks-header-actions">
          {!isOnline && <span className="tasks-connectivity is-offline" role="status">Hors ligne</span>}
          {isTaskOrNote && <button
            type="button"
            className="btn btn-outline tasks-sync-button"
            aria-label="Synchroniser"
            title="Synchroniser"
            onClick={() => void tasksQuery.refetch()}
            disabled={tasksQuery.isFetching || sessionUnavailable || !isOnline}
          >
            <span className={`material-symbols-rounded${tasksQuery.isFetching ? " is-spinning" : ""}`}>
              sync
            </span>
          </button>}
          {!sessionUnavailable && isTaskOrNote && (
            <button type="button" className="btn btn-primary tasks-create" onClick={openCreate} disabled={isBusy}>
              <span className="material-symbols-rounded" aria-hidden="true">add</span>
              {section === "tasks" ? "Nouvelle tâche" : "Nouvelle note"}
            </button>
          )}
        </div>
      </header>

      {sessionUnavailable ? (
        <section className="card tasks-session-card" role="alert">
          <span className="material-symbols-rounded">lock</span>
          <div>
            <h2>Activez votre liste privée</h2>
            <p>
              Confirmez le mot de passe de votre compte. Vous resterez connecté à l’application.
            </p>
            {sessionActivationError ? (
              <p className="tasks-session-error">{sessionActivationError}</p>
            ) : null}
          </div>
          <form className="tasks-session-form" onSubmit={handleTaskSessionActivation}>
            <label className="tasks-session-password">
              <span>Mot de passe</span>
              <input
                className="input"
                type="password"
                value={sessionPassword}
                autoComplete="current-password"
                disabled={isActivatingSession || !isOnline}
                onChange={(event) => setSessionPassword(event.target.value)}
              />
            </label>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!sessionPassword || isActivatingSession || !isOnline}
            >
              <span
                className={`material-symbols-rounded${isActivatingSession ? " is-spinning" : ""}`}
              >
                {isActivatingSession ? "sync" : "lock_open"}
              </span>
              {isActivatingSession ? "Activation…" : "Activer mes tâches"}
            </button>
          </form>
        </section>
      ) : null}

      {isTaskOrNote && (queryError || actionError) ? (
        <div className="app-toast app-toast-error tasks-toast" role="alert">
          <span className="material-symbols-rounded">error</span>
          <span>{actionError ?? getTaskErrorMessage(queryError)}</span>
          {actionError ? (
            <button type="button" onClick={() => setActionError(null)} aria-label="Fermer">
              <span className="material-symbols-rounded">close</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {notice ? (
        <div className="app-toast app-toast-success tasks-toast" role="status">
          <span className="material-symbols-rounded">check_circle</span>
          <span>{notice}</span>
        </div>
      ) : null}

      {!sessionUnavailable && <nav className="tasks-sections" aria-label="Espace personnel">
        <a id="task-section" href="#task-section" aria-current={section === "tasks" ? "page" : undefined} onClick={() => setSection("tasks")}>
          <span className="material-symbols-rounded" aria-hidden="true">checklist</span>Tâches <span className="tasks-count">{tasks.length}</span>
        </a>
        <a id="notes-heading" href="#notes-heading" aria-current={section === "notes" ? "page" : undefined} onClick={() => setSection("notes")}>
          <span className="material-symbols-rounded" aria-hidden="true">sticky_note_2</span>Notes <span className="tasks-count">{notes.length}</span>
        </a>
        <a id="commentaires-heading" href="#commentaires-heading" aria-current={section === "comments" ? "page" : undefined} onClick={() => setSection("comments")}>
          <span className="material-symbols-rounded" aria-hidden="true">chat_bubble</span>Commentaires
        </a>
        <a id="rapports-heading" href="#rapports-heading" aria-current={section === "reports" ? "page" : undefined} onClick={() => setSection("reports")}>
          <span className="material-symbols-rounded" aria-hidden="true">description</span>Rapports
        </a>
      </nav>}
      <dialog ref={composerRef} className="task-editor-dialog task-create-dialog" aria-labelledby="task-create-title"
        onCancel={event => { if (createTask.isPending) event.preventDefault(); }}
        onClose={() => { setComposing(false); setActiveMention(null); setActiveContractTag(null); }}>
        <form onSubmit={handleSubmit} className="task-editor-form">
          <div className="task-dialog-heading">
            <h2 id="task-create-title">Nouvelle tâche</h2>
            <button type="button" className="task-icon-button" aria-label="Fermer" disabled={createTask.isPending} onClick={() => composerRef.current?.close()}>
              <span className="material-symbols-rounded" aria-hidden="true">close</span>
            </button>
          </div>
          <div className="task-composer-input-wrap">
            <textarea
              ref={textareaRef}
              className="textarea task-composer-input"
              value={draft}
              rows={3}
              maxLength={1000}
              disabled={sessionUnavailable || createTask.isPending}
              placeholder="Ajouter une tâche…"
              aria-label="Description de la tâche"
              aria-haspopup="listbox"
              aria-controls={activeContractTag ? "task-contract-suggestions" : activeMention ? "task-mention-suggestions" : undefined}
              aria-activedescendant={
                activeMention && suggestions[highlightedIndex] ? `task-recipient-${highlightedIndex}` :
                activeContractTag && contractSuggestions[highlightedIndex] ? `task-contract-${highlightedIndex}` : undefined
              }
              onChange={(event) => {
                setDraft(event.target.value);
                updateComposerTokens(event.target.value, event.target.selectionStart);
              }}
              onClick={(event) =>
                updateComposerTokens(event.currentTarget.value, event.currentTarget.selectionStart)
              }
              onKeyUp={(event) => {
                if (["ArrowDown", "ArrowUp", "Enter", "Escape"].includes(event.key)) return;
                updateComposerTokens(event.currentTarget.value, event.currentTarget.selectionStart);
              }}
              onKeyDown={handleComposerKeyDown}
            />

            {activeMention ? (
              <div
                className="task-mention-menu"
                id="task-mention-suggestions"
                role="listbox"
                aria-label="Utilisateurs"
              >
                <div className="task-mention-menu-label">Transmettre à</div>
                {suggestions.length === 0 && <div className="task-contract-empty">{recipientsQuery.isFetching ? "Recherche…" : "Aucun destinataire trouvé"}</div>}
                {suggestions.map((suggestion, index) => (
                  <button
                    key={suggestion.id}
                    id={`task-recipient-${index}`}
                    type="button"
                    className={`task-mention-option search-options-enter${index === highlightedIndex ? " is-active" : ""}`}
                    role="option"
                    aria-selected={index === highlightedIndex}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectRecipient(suggestion)}
                  >
                    <span className="task-avatar" aria-hidden="true">
                      {suggestion.fullName.slice(0, 1).toUpperCase()}
                    </span>
                    <span>
                      <strong>{suggestion.fullName}</strong>
                      <small>@{suggestion.username}</small>
                    </span>
                    <span className="material-symbols-rounded" aria-hidden="true">arrow_forward</span>
                  </button>
                ))}
              </div>
            ) : null}

            {activeContractTag ? (
              <div
                className="task-mention-menu task-contract-menu"
                id="task-contract-suggestions"
                role="listbox"
                aria-label="Contrats par NIF"
              >
                <div className="task-mention-menu-label">Lier un contrat par NIF</div>
                {contractSuggestions.length > 0 ? (
                  contractSuggestions.map((contract, index) => (
                    <button
                      key={contract.id}
                      id={`task-contract-${index}`}
                      type="button"
                      className={`task-mention-option search-options-enter task-contract-option${index === highlightedIndex ? " is-active" : ""}`}
                      role="option"
                      aria-selected={index === highlightedIndex}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => selectContract(contract)}
                    >
                      <span className="task-avatar task-contract-avatar" aria-hidden="true">
                        #
                      </span>
                      <span>
                        <strong>#{contract.nif}</strong>
                        <small>
                          {contract.personName}
                          {contract.position ? ` · ${contract.position}` : ""}
                          {contract.fiscalYear ? ` · ${contract.fiscalYear}` : ""}
                        </small>
                      </span>
                      <span className="material-symbols-rounded" aria-hidden="true">link</span>
                    </button>
                  ))
                ) : (
                  <div className="task-contract-empty">
                    <span className={`material-symbols-rounded${contractSuggestionsQuery.isFetching ? " is-spinning" : ""}`}>
                      {contractSuggestionsQuery.isFetching ? "sync" : "search_off"}
                    </span>
                    {contractSuggestionsQuery.isFetching
                      ? "Recherche des contrats…"
                      : "Aucun contrat trouvé dans les données disponibles."}
                  </div>
                )}
              </div>
            ) : null}
          </div>

            <div className="task-composer-contexts">
              <div className="task-recipient-state">
                {recipient ? (
                  <>
                    <span className="material-symbols-rounded">send</span>
                    Sera transmise à <strong>{recipient.fullName}</strong>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft((current) =>
                          current.replace(`@${recipient.username}`, "").replace(/\s{2,}/g, " ")
                        );
                        setRecipient(null);
                      }}
                      aria-label="Retirer le destinataire"
                    >
                      <span className="material-symbols-rounded">close</span>
                    </button>
                  </>
                ) : (
                  <button type="button" className="task-token-action" onClick={() => startToken("@")}>
                    <span className="material-symbols-rounded" aria-hidden="true">alternate_email</span>Destinataire
                  </button>
                )}
              </div>
              <div className="task-recipient-state task-contract-state">
                {selectedContract ? (
                  <>
                    <span className="material-symbols-rounded">tag</span>
                    Contrat <strong>#{selectedContract.nif}</strong>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(current => {
                          const nif = normalizeContractNif(selectedContract.nif);
                          const tag = [...contractTagMatches(current)].find(match => normalizeContractNif(match[1]) === nif);
                          return tag ? (current.slice(0, tag.index) + current.slice(tag.index! + tag[0].length)).replace(/ {2,}/g, " ") : current;
                        });
                        setSelectedContract(null);
                        setDraftContracts(current => current.filter(ref => ref.id !== selectedContract.id));
                      }}
                      aria-label="Retirer le contrat"
                    >
                      <span className="material-symbols-rounded">close</span>
                    </button>
                  </>
                ) : (
                  <button type="button" className="task-token-action" onClick={() => startToken("#")}>
                    <span className="material-symbols-rounded" aria-hidden="true">tag</span>Lier un contrat
                  </button>
                )}
              </div>
            </div>
          <ChecklistEditor items={draftItems} onChange={setDraftItems} disabled={createTask.isPending} />
          <DueDateField value={draftDueDate} onChange={setDraftDueDate} disabled={createTask.isPending} />
          {editorError && <p className="task-editor-error" role="alert">{editorError}</p>}
          <div className="task-editor-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!canCreateTask || createTask.isPending || sessionUnavailable}
            >
              <span className="material-symbols-rounded" aria-hidden="true">
                {recipient ? "send" : "add_task"}
              </span>
              {createTask.isPending
                ? "Envoi…"
                : recipient
                  ? "Transmettre"
                  : "Ajouter"}
            </button>
          </div>
        </form>
      </dialog>

      {!sessionUnavailable && section === "comments" && user &&
        <MyCommentsSection key={`${user.workspaceId}:${user.id}`} workspaceId={user.workspaceId} userId={user.id} />}
      {!sessionUnavailable && section === "reports" && user && <ImportReportsSection key={`${user.workspaceId}:${user.id}`} user={user} />}
      {!sessionUnavailable && isTaskOrNote && (
        <section className="tasks-content" aria-label={section === "tasks" ? "Tâches" : "Notes"}>
          <div className="tasks-tools">
            <label className="tasks-search-field">
              <span className="material-symbols-rounded" aria-hidden="true">search</span>
              <input
                type="search"
                aria-label={section === "tasks" ? "Rechercher les tâches" : "Rechercher les notes"}
                placeholder={section === "tasks" ? "Rechercher une tâche…" : "Rechercher une note…"}
                value={section === "tasks" ? search : noteSearch}
                onChange={event => section === "tasks" ? setSearch(event.target.value) : setNoteSearch(event.target.value)}
              />
            </label>
            {section === "tasks" && (
              <div className="task-display-tools">
              <button type="button" className="btn btn-outline task-today-filter" aria-pressed={dueOnly}
                onClick={() => { setDueOnly(!dueOnly); if (!dueOnly) setFilter("all"); }}>
                <span className="material-symbols-rounded" aria-hidden="true">event</span>À traiter aujourd’hui
              </button>
              <div className="task-view-switch" role="group" aria-label="Mode d’affichage">
                <button type="button" aria-pressed={view === "kanban"} onClick={() => setView("kanban")}>
                  <span className="material-symbols-rounded" aria-hidden="true">view_kanban</span>Tableau
                </button>
                <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>
                  <span className="material-symbols-rounded" aria-hidden="true">view_list</span>Liste
                </button>
              </div>
              </div>
            )}
          </div>
          {section === "tasks" && view === "list" && (
            <div className="tasks-stage-filters" role="group" aria-label="Filtrer les tâches">
              {[{ status: "all" as const, label: "Toutes" }, ...TASK_COLUMNS].map(({ status, label }) => (
                <button key={status} type="button" aria-pressed={filter === status} onClick={() => setFilter(status)}>
                  {label} <span>{counts[status]}</span>
                </button>
              ))}
            </div>
          )}
          {tasksQuery.isLoading ? (
            <div className="tasks-loading" role="status">
              <span className="material-symbols-rounded is-spinning" aria-hidden="true">sync</span>Chargement…
            </div>
          ) : section === "notes" ? (
            <ResultRows key="notes" className="notes-grid" empty={<EmptyTasks icon="sticky_note_2" label={noteSearch.trim() ? "Aucune note trouvée" : "Aucune note"} />}>
              {visibleNotes.map(note => {
                const { body, items } = readChecklist(note.notes);
                const [title, ...lines] = noteText(note, body).split("\n");
                return (
                  <article key={note.id} className="note-card">
                    <button type="button" className="note-open-button" disabled={isBusy} onClick={() => openEditor(note)}>
                      <span className="material-symbols-rounded" aria-hidden="true">sticky_note_2</span>
                      <strong>{title}</strong>
                      {lines.length > 0 && <span className="note-excerpt">{lines.join("\n").trim()}</span>}
                    </button>
                    <TaskChecklist items={items} pending={pendingCheck?.taskId === note.id ? pendingCheck : undefined}
                      disabled={isBusy} onChange={change => void changeChecklist(note.id, change)} />
                    <footer>
                      <time dateTime={note.updatedAt}>{taskDateFormatter.format(new Date(note.updatedAt))}</time>
                      <button type="button" className="task-icon-button" aria-label={`Supprimer la note ${title}`} title="Supprimer la note" disabled={isBusy} onClick={() => void removeTask(note.id, true)}>
                        <span className="material-symbols-rounded" aria-hidden="true">delete</span>
                      </button>
                    </footer>
                  </article>
                );
              })}
            </ResultRows>
          ) : dueOnly && eligibleTasks.length === 0 ? (
            <EmptyTasks icon="event_available" label="Aucune tâche à traiter aujourd’hui" />
          ) : view === "list" ? (
            <ResultRows key="tasks" className="tasks-list" empty={<EmptyTasks icon="checklist" label={search.trim() ? "Aucune tâche trouvée" : filter === "all" ? "Aucune tâche" : "Aucune tâche à cette étape"} />}>
              {visibleTasks.map(renderTask)}
            </ResultRows>
          ) : (
            <div className="tasks-board" role="group" aria-label="Tableau de suivi">
              {TASK_COLUMNS.map(column => {
                const items = visibleTasks.filter(task => task.status === column.status);
                return (
                  <section
                    key={column.status}
                    className={`tasks-lane is-${column.status}${dragTargetStatus === column.status ? " is-drop-target" : ""}`}
                    aria-label={`Colonne ${column.label}`}
                    onDragOver={event => {
                      if (!draggedTaskId) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      setDragTargetStatus(column.status);
                    }}
                    onDrop={event => handleDrop(event, column.status)}
                  >
                    <header>
                      <span className="tasks-stage-dot" aria-hidden="true" />
                      <h2>{column.label}</h2>
                      <span className="tasks-count"><AnimatedCount value={items.length} /></span>
                    </header>
                    <ResultRows className="tasks-lane-body" empty={
                      <div className="tasks-lane-empty">{search.trim() ? "Aucun résultat" : "Aucune tâche"}</div>
                    }>{items.map(renderTask)}</ResultRows>
                  </section>
                );
              })}
            </div>
          )}
        </section>
      )}
      <dialog ref={dialogRef} className="task-editor-dialog" aria-labelledby="task-editor-title" onCancel={event => { event.preventDefault(); closeEditor(); }}>
        <form onSubmit={saveEdit} className="task-editor-form" onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); event.currentTarget.requestSubmit(); } }}>
          <h2 id="task-editor-title">{newNote ? "Nouvelle note" : editingTask?.kind === "note" ? "Modifier la note" : "Modifier la tâche"}</h2>
          <textarea autoFocus className="textarea" aria-label={isNoteEditor ? "Notes" : "Tâche"}
            placeholder={isNoteEditor ? "Écrire une note…" : "Tâche"} value={editorText}
            maxLength={isNoteEditor ? 10000 : 1000} rows={isNoteEditor && !editItems.length ? 8 : 3}
            disabled={editTask.isPending || createTask.isPending}
            onChange={event => isNoteEditor ? setEditNotes(event.target.value) : setEditContent(event.target.value)} />
          <ChecklistEditor items={editItems} onChange={setEditItems} disabled={editTask.isPending || createTask.isPending} />
          {!isNoteEditor && <DueDateField value={editDueDate} onChange={setEditDueDate} disabled={editTask.isPending} />}
          {editorError && <p className="task-editor-error" role="alert">{editorError}</p>}
          <div className="task-editor-actions">
            <button type="button" className="btn btn-outline" disabled={editTask.isPending || createTask.isPending} onClick={closeEditor}>Annuler</button>
            <button type="submit" className="btn btn-primary" disabled={!canSaveEdit || editTask.isPending || createTask.isPending}>{editTask.isPending || createTask.isPending ? "Enregistrement…" : "Enregistrer"}</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

function EmptyTasks({ icon, label }: { icon: string; label: string }) {
  return <div className="tasks-empty-state">
    <span className="material-symbols-rounded" aria-hidden="true">{icon}</span>
    <h2>{label}</h2>
  </div>;
}

function TaskStatusSelect({
  task,
  disabled,
  onChange
}: {
  task: PersonalTask;
  disabled: boolean;
  onChange: (status: TaskStatus) => void;
}) {
  return (
    <label className={`task-status-control is-${task.status}`}>
      <span className="material-symbols-rounded" aria-hidden="true">
        {task.status === "todo"
          ? "radio_button_unchecked"
          : task.status === "in_progress"
            ? "pending"
            : "task_alt"}
      </span>
      <select
        value={task.status}
        disabled={disabled}
        aria-label={`Étape de la tâche : ${task.content}`}
        onChange={(event) => onChange(event.target.value as TaskStatus)}
      >
        {TASK_COLUMNS.map((column) => (
          <option key={column.status} value={column.status}>
            {TASK_STATUS_LABELS[column.status]}
          </option>
        ))}
      </select>
    </label>
  );
}

const dueFormatter = new Intl.DateTimeFormat("fr-HT", { day: "numeric", month: "short", year: "numeric" });

function DueDateField({ value, onChange, disabled }: { value: string; onChange: (value: string) => void; disabled: boolean }) {
  const id = useId();
  return <div className="task-due-field">
    <label htmlFor={id}>Échéance</label>
    <div className="task-due-input">
      <input id={id} type="date" className="input" value={value} max="9999-12-31" disabled={disabled}
        onChange={event => onChange(event.target.value)} />
      {value && <button type="button" className="task-icon-button" aria-label="Retirer l’échéance"
        disabled={disabled} onClick={() => onChange("")}>
        <span className="material-symbols-rounded" aria-hidden="true">close</span>
      </button>}
    </div>
  </div>;
}

function TaskTitle({ content, contracts, disabled, onEdit }: {
  content: string; contracts: TaskContractRef[]; disabled: boolean; onEdit: () => void;
}) {
  const matches = [...contractTagMatches(content)];
  if (!matches.length) return <button type="button" className="task-item-title" disabled={disabled}
    title="Modifier la tâche" onClick={onEdit}>{content}</button>;

  const parts = [];
  let offset = 0;
  for (const match of matches) {
    parts.push(content.slice(offset, match.index));
    const nif = match[1];
    const links = contracts.filter(ref => normalizeContractNif(ref.nif) === normalizeContractNif(nif));
    const query = links.length === 1 ? "?" + new URLSearchParams({ id: links[0].id }) : "";
    parts.push(<Link key={match.index} className="task-inline-contract-tag" draggable={false}
      aria-label={`Ouvrir le contrat #${nif}`} to={`/app/taches/contrat/${encodeURIComponent(nif)}${query}`}>{match[0]}</Link>);
    offset = match.index! + match[0].length;
  }
  return <div className="task-item-title task-linked-title">
    <span>{parts}{content.slice(offset)}</span>
    <button type="button" className="task-icon-button" title="Modifier la tâche" aria-label={`Modifier la tâche ${content}`}
      disabled={disabled} onClick={onEdit}><span className="material-symbols-rounded" aria-hidden="true">edit</span></button>
  </div>;
}
