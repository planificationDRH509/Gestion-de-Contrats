import { useSessionState } from "../../lib/navigationState";
import { AnimatedCount, ResultRows } from "../../app/ui/resultMotion";
import { PersonAttachmentsDialog } from '../attachments/PersonAttachmentsDialog';
import { PersonAttachmentsButton } from '../attachments/PersonAttachmentsButton';
import { usePendingSync } from "../../lib/usePendingSync";
import { Children, memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AutocompleteField, type AutocompleteItem } from "../../app/ui/AutocompleteField";
import { Gender } from "../../data/types";
import { formatFirstName, formatLastName } from "../../lib/format";
import {
  formatNifInput,
  formatNifInputElement,
  prepareNifDigitOverwrite
} from "../../lib/nifInput";
import { matchesPersonSearch } from "../../lib/personSearch";
import { getNextSpreadsheetCell } from "../../lib/spreadsheetNavigation";
import {
  useAddresses
} from "../settings/suggestionsApi";
import {
  useIdentificationList,
  useCreateIdentification,
  useUpdateIdentification,
  useDeleteIdentification,
  IdentificationRow
} from "./identificationApi";
import "../contracts/contractsSpreadsheet.css";
import "./identificationSpreadsheet.css";

type SpreadsheetFieldKey = "nif" | "firstName" | "lastName" | "gender" | "ninu" | "phone" | "address";

type SpreadsheetDraft = {
  nif: string;
  firstName: string;
  lastName: string;
  gender: Gender | "";
  ninu: string;
  phone: string;
  address: string;
};

type SpreadsheetNewRow = {
  id: string;
  draft: SpreadsheetDraft;
};

type SpreadsheetColumn = {
  key: SpreadsheetFieldKey;
  label: string;
  width: number;
  min: number;
};

const COLUMNS: SpreadsheetColumn[] = [
  { key: "nif", label: "NIF", width: 160, min: 140 },
  { key: "firstName", label: "Prénom", width: 160, min: 120 },
  { key: "lastName", label: "Nom", width: 160, min: 120 },
  { key: "gender", label: "Sexe", width: 100, min: 80 },
  { key: "ninu", label: "NINU", width: 160, min: 140 },
  { key: "phone", label: "Téléphone", width: 170, min: 140 },
  { key: "address", label: "Adresse", width: 300, min: 200 },
];

const EMPTY_DRAFT: SpreadsheetDraft = {
  nif: "",
  firstName: "",
  lastName: "",
  gender: "",
  ninu: "",
  phone: "",
  address: "",
};

const EMPTY_NEW_ROWS_COUNT = 5;
const NAVIGABLE_COLUMN_COUNT = 7;

function createEmptyDraft(): SpreadsheetDraft {
  return { ...EMPTY_DRAFT };
}

function createNewRow(): SpreadsheetNewRow {
  return {
    id: `new_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    draft: createEmptyDraft()
  };
}

function formatNinuInput(value: string): string {
  return value.replace(/\D/g, "").slice(0, 10);
}

function toDraft(row: IdentificationRow): SpreadsheetDraft {
  return {
    nif: row.nif,
    firstName: row.prenom,
    lastName: row.nom,
    gender: (row.sexe as Gender) || "Homme",
    ninu: row.ninu || "",
    phone: row.telephone || "",
    address: row.adresse,
  };
}

function isDraftEmpty(draft: SpreadsheetDraft): boolean {
  return (
    !draft.nif.trim() &&
    !draft.firstName.trim() &&
    !draft.lastName.trim() &&
    !draft.ninu.trim() &&
    !draft.phone.trim() &&
    !draft.address.trim()
  );
}

function normalizeDraft(draft: SpreadsheetDraft): SpreadsheetDraft {
  return {
    nif: formatNifInput(draft.nif),
    firstName: formatFirstName(draft.firstName),
    lastName: formatLastName(draft.lastName),
    gender: draft.gender === "Femme" ? "Femme" : draft.gender === "Homme" ? "Homme" : "",
    ninu: formatNinuInput(draft.ninu),
    phone: draft.phone.trim(),
    address: draft.address.trim(),
  };
}

function validateDraft(draft: SpreadsheetDraft): string | null {
  if (!/^\d{3}-\d{3}-\d{3}-\d$/.test(draft.nif)) {
    return "NIF invalide (format attendu: XXX-XXX-XXX-X).";
  }
  if (!draft.firstName) return "Le prénom est obligatoire.";
  if (!draft.lastName) return "Le nom est obligatoire.";
  if (draft.gender !== "Homme" && draft.gender !== "Femme") return "Le sexe est obligatoire.";
  if (!draft.address) return "L'adresse est obligatoire.";
  return null;
}

type SyncState = "saved" | "saving" | "unsaved" | "error" | "empty" | "queued" | "local";
export type IdentificationSpreadsheetZoomMode = "fit" | "custom";

function IdentityCells({ children, gridTemplateColumns }: { children: ReactNode; gridTemplateColumns: string }) {
  return (
    <div className="contracts-sheet-row" style={{ gridTemplateColumns }}>
      {Children.map(children, (child, index) => (
        <div
          className="contracts-sheet-cell"
          data-field={COLUMNS[index].key}
          style={{ "--sheet-cell-bg": `var(--sheet-column-${index}, var(--sheet-row-bg))` } as React.CSSProperties}
        >
          {child}
        </div>
      ))}
    </div>
  );
}

function IdentityRowError({ error }: { error?: string }) {
  if (!error) return null;
  return (
    <div className="sheet-row-messages">
      <div className="contracts-sheet-inline-error">
        <span className="material-symbols-rounded" aria-hidden="true">error</span>
        {error}
      </div>
    </div>
  );
}

const ExistingIdentityRow = memo(function ExistingIdentityRow({
  identity, workspaceId, saving, syncState, label, error, gridTemplateColumns,
  onEdit, onAttachments, onDelete, onSave, onCancel, children
}: {
  identity: IdentificationRow;
  workspaceId: string;
  saving: boolean;
  syncState: SyncState;
  label: string;
  error?: string;
  gridTemplateColumns: string;
  onEdit: (nif: string) => void;
  onAttachments: (identity: IdentificationRow) => void;
  onDelete: (input: { nif: string; workspaceId: string }) => void;
  onSave?: () => void;
  onCancel?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="contracts-sheet-row-wrap">
      <div className={`contracts-sheet-row-shell ${children ? 'is-editing' : ''}`}>
        <div className={`contracts-sheet-state-cell ${syncState === "saved" ? "saved" : (syncState === "saving" || syncState === "queued" || syncState === "local") ? "pending" : syncState === "error" ? "error" : "unsaved"}`} title={label} aria-label={label}>
          <span className={`material-symbols-rounded contracts-sheet-state-status-icon ${saving ? "is-spinning" : ""}`}>
            {saving ? "sync" : syncState === "error" ? "error" : syncState === "queued" ? "cloud_upload" : syncState === "local" ? "devices" : syncState === "unsaved" ? "edit" : "check_circle"}
          </span>
          {!saving ? (
            <div className={`contracts-sheet-state-actions ${children ? "has-visible-action" : ""}`}>
              {children ? (
                <>
                  <button className="icon-btn contracts-sheet-action-btn save" onClick={onSave} title="Enregistrer" aria-label="Enregistrer">
                    <span className="material-symbols-rounded">check</span>
                  </button>
                  <button className="icon-btn contracts-sheet-action-btn cancel" onClick={onCancel} title="Annuler" aria-label="Annuler">
                    <span className="material-symbols-rounded">close</span>
                  </button>
                </>
              ) : (
                <>
                  <PersonAttachmentsButton className="contracts-sheet-action-btn" person={{
                    workspaceId: identity.workspace_id,
                    applicantId: identity.id || identity.nif,
                    nif: identity.nif,
                    firstName: identity.prenom,
                    lastName: identity.nom
                  }} onClick={() => onAttachments(identity)} />
                  <button className="icon-btn contracts-sheet-action-btn edit" onClick={() => onEdit(identity.nif)} title="Modifier" aria-label="Modifier">
                    <span className="material-symbols-rounded">edit</span>
                  </button>
                  <button className="icon-btn contracts-sheet-action-btn delete" onClick={() => { if(confirm("Supprimer cette entrée ?")) onDelete({ nif: identity.nif, workspaceId }); }} title="Supprimer cette entrée" aria-label="Supprimer cette entrée">
                    <span className="material-symbols-rounded">delete</span>
                  </button>
                </>
              )}
            </div>
          ) : null}
        </div>

        {children || (
          <IdentityCells gridTemplateColumns={gridTemplateColumns}>
            <div className="contracts-sheet-cell-text">{identity.nif}</div>
            <div className="contracts-sheet-cell-text">{identity.prenom}</div>
            <div className="contracts-sheet-cell-text">{identity.nom}</div>
            <div className="contracts-sheet-cell-text">{identity.sexe}</div>
            <div className="contracts-sheet-cell-text">{identity.ninu || "-"}</div>
            <div className="contracts-sheet-cell-text">{identity.telephone || "-"}</div>
            <div className="contracts-sheet-cell-text is-secondary">{identity.adresse}</div>
          </IdentityCells>
        )}
        <IdentityRowError error={error} />
      </div>
    </div>
  );
});

const STATUS_COLUMN_WIDTH = 112;

export function IdentificationSpreadsheetView({ 
  workspaceId, 
  userId, 
  searchQuery = "",
  zoomMode = "custom",
  zoomPercent = 100,
  controls
}: { 
  workspaceId: string, 
  userId: string, 
  searchQuery?: string,
  zoomMode?: IdentificationSpreadsheetZoomMode,
  zoomPercent?: number;
  controls?: ReactNode;
}) {
  const pendingSync = usePendingSync();
  const cloudEnabled = (import.meta.env.VITE_DATA_PROVIDER ?? "local") === "supabase";
  const { data: identities = [], isLoading } = useIdentificationList(workspaceId);
  const createIdentity = useCreateIdentification();
  const updateIdentity = useUpdateIdentification();
  const deleteIdentity = useDeleteIdentification();
  const { data: allAddresses = [] } = useAddresses(workspaceId);

  const [draftById, setDraftById] = useState<Record<string, SpreadsheetDraft>>({});
  const [newRows, setNewRows] = useState<SpreadsheetNewRow[]>(() =>
    Array.from({ length: EMPTY_NEW_ROWS_COUNT }, () => createNewRow())
  );
  const [savingRows, setSavingRows] = useState<Record<string, boolean>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [currentPage, setCurrentPage] = useSessionState("IdentificationSpreadsheetView.currentPage", 1);
  const [attachmentIdentity, setAttachmentIdentity] = useState<IdentificationRow | null>(null);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [activeColumn, setActiveColumn] = useState<number | null>(null);
  const pageSize = 50;

  const filteredIdentities = useMemo(() => {
    if (!searchQuery.trim()) return identities;
    return identities.filter((identity) => matchesPersonSearch({
      firstName: identity.prenom,
      lastName: identity.nom,
      nif: identity.nif,
      ninu: identity.ninu,
      phone: identity.telephone
    }, searchQuery));
  }, [identities, searchQuery]);

  const totalPages = Math.ceil(filteredIdentities.length / pageSize) || 1;
  const previousSearch = useRef(searchQuery);
  useEffect(() => {
    if (previousSearch.current !== searchQuery) setCurrentPage(1);
    else if (!isLoading && currentPage > totalPages) setCurrentPage(totalPages);
    previousSearch.current = searchQuery;
  }, [currentPage, isLoading, searchQuery, setCurrentPage, totalPages]);
  const paginatedIdentities = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredIdentities.slice(start, start + pageSize);
  }, [filteredIdentities, currentPage, pageSize]);

  const syncByIdentity = useMemo(() => {
    const pendingApplicants = pendingSync.filter(item =>
      !item.syncedAt && item.workspaceId === workspaceId && item.type.startsWith("applicant.")
    );
    const states = new Map<IdentificationRow, string | null>();
    for (const identity of paginatedIdentities) {
      for (const item of pendingApplicants) {
        if (item.payload.nif !== identity.nif && item.payload.id !== (identity.id ?? identity.nif)) continue;
        states.set(identity, item.lastError || null);
        if (item.lastError) break;
      }
    }
    return states;
  }, [paginatedIdentities, pendingSync, workspaceId]);

  const [columnWidths, setColumnWidths] = useState<Record<SpreadsheetFieldKey, number>>(
    () => COLUMNS.reduce((acc, column) => {
      acc[column.key] = column.width;
      return acc;
    }, {} as Record<SpreadsheetFieldKey, number>)
  );
  const [resizing, setResizing] = useState<{
    key: SpreadsheetFieldKey;
    startX: number;
    startWidth: number;
  } | null>(null);

  const sheetRootRef = useRef<HTMLDivElement>(null);
  const sheetScrollRef = useRef<HTMLDivElement>(null);
  const [sheetViewportWidth, setSheetViewportWidth] = useState(0);
  const identitiesMap = useMemo(() => new Map(identities.map(i => [i.nif, i])), [identities]);

  const addressItems: AutocompleteItem[] = useMemo(() => 
    allAddresses.map(a => ({ id: a.id, label: a.label })), [allAddresses]
  );


  function focusGridCell(rowKey: string, columnIndex: number) {
    const selector = `[data-sheet-row="${rowKey}"][data-sheet-col="${columnIndex}"]`;
    const target = sheetRootRef.current?.querySelector<HTMLElement>(selector);
    target?.focus();
  }

  useEffect(() => {
    const target = sheetScrollRef.current;
    if (!target) return;

    const updateWidth = () => setSheetViewportWidth(target.clientWidth);
    updateWidth();

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateWidth);
      observer.observe(target);
      return () => observer.disconnect();
    }

    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, [isLoading]);

  useEffect(() => {
    if (!resizing) return;

    const onMouseMove = (event: MouseEvent) => {
      const column = COLUMNS.find((item) => item.key === resizing.key);
      if (!column) return;
      setColumnWidths((prev) => ({
        ...prev,
        [resizing.key]: Math.max(
          column.min,
          resizing.startWidth + (event.clientX - resizing.startX)
        )
      }));
    };
    const onMouseUp = () => {
      setResizing(null);
      document.body.classList.remove("sheet-is-resizing");
    };

    document.body.classList.add("sheet-is-resizing");
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      document.body.classList.remove("sheet-is-resizing");
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [resizing]);

  function clearNewRow(rowId: string) {
    setNewRows((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, draft: createEmptyDraft() } : row))
    );
    setRowErrors((prev) => {
      if (!prev[rowId]) return prev;
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    window.requestAnimationFrame(() => {
      focusGridCell(rowId, 0);
    });
  }

  function insertNewRowAfter(rowId: string) {
    const insertedRow = createNewRow();
    setNewRows((prev) => {
      const index = prev.findIndex((row) => row.id === rowId);
      if (index < 0) return [...prev, insertedRow];
      return [...prev.slice(0, index + 1), insertedRow, ...prev.slice(index + 1)];
    });
    window.requestAnimationFrame(() => {
      focusGridCell(insertedRow.id, 0);
    });
  }

  function renderRowStatusIcon(
    syncState: SyncState,
    label: string,
    options?: {
      onAddClick?: () => void;
      addLabel?: string;
      onDeleteClick?: () => void;
      deleteLabel?: string;
    }
  ) {
    let icon = "radio_button_unchecked";
    let colorClass = "empty";

    if (syncState === "saved") {
      icon = "check_circle";
      colorClass = "saved";
    } else if (syncState === "saving") {
      icon = "sync";
      colorClass = "pending";
    } else if (syncState === "queued" || syncState === "local") {
      icon = syncState === "queued" ? "cloud_upload" : "devices";
      colorClass = "pending";
    } else if (syncState === "unsaved") {
      icon = "edit";
      colorClass = "unsaved";
    } else if (syncState === "error") {
      icon = "error";
      colorClass = "error";
    }

    return (
      <div
        className={`contracts-sheet-state-cell ${colorClass}`}
        title={label}
        aria-label={label}
      >
        <span className={`material-symbols-rounded contracts-sheet-state-status-icon ${syncState === "saving" ? "is-spinning" : ""}`}>
          {icon}
        </span>
        {options?.onAddClick || options?.onDeleteClick ? (
          <div className="contracts-sheet-state-actions">
            {options?.onAddClick ? (
              <button
                type="button"
                className="icon-btn contracts-sheet-add-row-btn"
                title={options.addLabel ?? "Ajouter une ligne en dessous"}
                aria-label={options.addLabel ?? "Ajouter une ligne en dessous"}
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  event.stopPropagation();
                  options.onAddClick?.();
                }}
              >
                <span className="material-symbols-rounded">add</span>
              </button>
            ) : null}
            {options?.onDeleteClick ? (
            <button
              type="button"
              className="icon-btn contracts-sheet-delete-btn"
              title={options.deleteLabel ?? "Effacer cette ligne"}
              aria-label={options.deleteLabel ?? "Effacer cette ligne"}
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={(event) => {
                event.stopPropagation();
                options.onDeleteClick?.();
              }}
            >
              <span className="material-symbols-rounded">delete</span>
            </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  function handleGridArrowNavigation(event: React.KeyboardEvent, rowKey: string, columnIndex: number) {
    if (event.defaultPrevented) return;

    if (event.key === "Enter") {
      event.preventDefault();
      const rows = [...newRows.map((row) => row.id), ...paginatedIdentities.map((identity) => identity.nif)];
      const nextCell = getNextSpreadsheetCell(rows, rowKey, columnIndex, NAVIGABLE_COLUMN_COUNT);
      if (nextCell) {
        window.requestAnimationFrame(() => {
          focusGridCell(nextCell.rowKey, nextCell.columnIndex);
        });
      }
      return;
    }

    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
    
    // Simple navigation logic
    const rows = [...newRows.map(r => r.id), ...paginatedIdentities.map(i => i.nif)];
    const rowIndex = rows.indexOf(rowKey);
    
    let nextRowIndex = rowIndex;
    let nextColIndex = columnIndex;

    if (event.key === "ArrowUp") nextRowIndex = Math.max(0, rowIndex - 1);
    if (event.key === "ArrowDown") nextRowIndex = Math.min(rows.length - 1, rowIndex + 1);
    if (event.key === "ArrowLeft") nextColIndex = Math.max(0, columnIndex - 1);
    if (event.key === "ArrowRight") nextColIndex = Math.min(NAVIGABLE_COLUMN_COUNT - 1, columnIndex + 1);

    if (nextRowIndex !== rowIndex || nextColIndex !== columnIndex) {
      event.preventDefault();
      focusGridCell(rows[nextRowIndex], nextColIndex);
    }
  }

  function checkAutoNext(rowId: string, colIndex: number, key: SpreadsheetFieldKey, value: string) {
    let complete = false;
    if (key === "nif") {
      const digits = value.replace(/\D/g, "");
      if (digits.length === 10) complete = true;
    } else if (key === "ninu") {
      const digits = value.replace(/\D/g, "");
      if (digits.length === 10) complete = true;
    } else if (key === "gender") {
      if (value === "Homme" || value === "Femme") complete = true;
    }

    if (complete) {
      window.requestAnimationFrame(() => {
        focusGridCell(rowId, colIndex + 1);
      });
    }
  }

  async function handleSaveNew(rowId: string) {
    const row = newRows.find(r => r.id === rowId);
    if (!row || isDraftEmpty(row.draft) || savingRows[rowId]) return;

    const candidate = normalizeDraft(row.draft);
    const error = validateDraft(candidate);
    if (error) {
      setRowErrors(prev => ({ ...prev, [rowId]: error }));
      return;
    }

    setSavingRows(prev => ({ ...prev, [rowId]: true }));
    try {
      // Check NIF uniqueness locally first if possible, but API handles it too
      await createIdentity.mutateAsync({
        nif: candidate.nif,
        prenom: candidate.firstName,
        nom: candidate.lastName,
        sexe: candidate.gender as Gender,
        ninu: candidate.ninu || null,
        telephone: candidate.phone || null,
        adresse: candidate.address,
        workspace_id: workspaceId,
        created_by: userId
      });

      setNewRows(prev => prev.map(r => r.id === rowId ? createNewRow() : r));
      setRowErrors(prev => { const n = { ...prev }; delete n[rowId]; return n; });
    } catch (e: any) {
      setRowErrors(prev => ({ ...prev, [rowId]: e.message }));
    } finally {
      setSavingRows(prev => ({ ...prev, [rowId]: false }));
    }
  }

  function setExistingField(originalNif: string, key: SpreadsheetFieldKey, value: string) {
    setDraftById((prev) => {
      const identity = identitiesMap.get(originalNif);
      const source = prev[originalNif] ?? (identity ? toDraft(identity) : EMPTY_DRAFT);
      const next: SpreadsheetDraft = { ...source };

      if (key === "nif") next.nif = formatNifInput(value);
      else if (key === "ninu") next.ninu = formatNinuInput(value);
      else if (key === "gender") {
        const v = value.toUpperCase();
        next.gender = v.startsWith("F") ? "Femme" : v.startsWith("H") || v.startsWith("M") ? "Homme" : v as any;
      } else {
        (next[key] as string) = value;
      }

      return { ...prev, [originalNif]: next };
    });

    setRowErrors((prev) => {
      if (!prev[originalNif]) return prev;
      const next = { ...prev };
      delete next[originalNif];
      return next;
    });
  }

  async function handleSaveExisting(originalNif: string) {
    const draft = draftById[originalNif];
    if (!draft || savingRows[originalNif]) return;

    const candidate = normalizeDraft(draft);
    const original = toDraft(identitiesMap.get(originalNif)!);
    
    if (JSON.stringify(candidate) === JSON.stringify(original)) return;

    const error = validateDraft(candidate);
    if (error) {
      setRowErrors(prev => ({ ...prev, [originalNif]: error }));
      return;
    }

    setSavingRows(prev => ({ ...prev, [originalNif]: true }));
    try {
      await updateIdentity.mutateAsync({
        oldNif: originalNif,
        workspaceId,
        nif: candidate.nif,
        prenom: candidate.firstName,
        nom: candidate.lastName,
        sexe: candidate.gender as Gender,
        ninu: candidate.ninu || null,
        telephone: candidate.phone || null,
        adresse: candidate.address,
      });

      // If NIF changed, we need to move the draft to the new NIF key or just clear it
      if (candidate.nif !== originalNif) {
        setDraftById(prev => {
          const next = { ...prev };
          delete next[originalNif];
          return next;
        });
      }

      setEditingRowId(null);
      setRowErrors(prev => { const n = { ...prev }; delete n[originalNif]; return n; });
    } catch (e: any) {
      setRowErrors(prev => ({ ...prev, [originalNif]: e.message }));
    } finally {
      setSavingRows(prev => ({ ...prev, [originalNif]: false }));
    }
  }

  function cancelEditing(nif: string) {
    setActiveColumn(null);
    setEditingRowId(null);
    setDraftById(prev => {
      const next = { ...prev };
      delete next[nif];
      return next;
    });
    setRowErrors(prev => {
      const next = { ...prev };
      delete next[nif];
      return next;
    });
  }

  if (isLoading) return <div className="empty-state">Chargement...</div>;

  const gridTemplateColumns = COLUMNS.map(c => `${columnWidths[c.key]}px`).join(" ");
  const sheetGridWidth =
    COLUMNS.reduce((total, column) => total + columnWidths[column.key], 0) + STATUS_COLUMN_WIDTH;
  const effectiveZoom =
    zoomMode === "fit"
      ? sheetViewportWidth
        ? Math.max(sheetViewportWidth < 900 ? 0.9 : 0.35, Math.min(1, (sheetViewportWidth - 16) / sheetGridWidth))
        : 1
      : Math.max(0.5, Math.min(2, zoomPercent / 100));

  return (
    <div
      className="contracts-sheet-wrapper contracts-data-sheet identification-sheet-wrapper"
      ref={sheetRootRef}
      style={{
        "--sheet-nif-left": `${STATUS_COLUMN_WIDTH}px`,
        "--entry-width": `${sheetViewportWidth / effectiveZoom}px`,
        "--sheet-zoom": effectiveZoom
      } as React.CSSProperties}
    >
      <div className="sheet-edit-toolbar">
        <div className="contracts-sheet-overview-stats">
          {searchQuery.trim() ? (
            <span className="contracts-sheet-stat is-accent">
              <span className="material-symbols-rounded">filter_alt</span>
              <AnimatedCount value={filteredIdentities.length} /> résultat{filteredIdentities.length > 1 ? "s" : ""}
            </span>
          ) : null}
          <span className="contracts-sheet-stat">
            <span className="material-symbols-rounded">group</span>
            {identities.length} fiche{identities.length > 1 ? "s" : ""}
          </span>
        </div>
        <div className="sheet-edit-controls">{controls}</div>
      </div>

      <div className="contracts-sheet-scroll" ref={sheetScrollRef}>
        <div
          className="contracts-sheet-grid"
          onFocusCapture={event => {
            const column = (event.target as HTMLElement).dataset.sheetCol;
            setActiveColumn(column === undefined ? null : Number(column));
          }}
          onBlurCapture={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setActiveColumn(null);
          }}
          style={{
            minWidth: `${sheetGridWidth}px`,
            zoom: effectiveZoom,
            ...(activeColumn === null ? {} : { [`--sheet-column-${activeColumn}`]: "var(--sheet-column-tint)" })
          } as React.CSSProperties}
        >
          <div className="contracts-sheet-header-shell">
            <div className="contracts-sheet-state-head" title="Synchronisation">
              <span className="material-symbols-rounded">sync</span>
            </div>
            <div className="contracts-sheet-header" style={{ gridTemplateColumns }}>
              {COLUMNS.map((c, index) => (
                <div key={c.key} data-field={c.key} className={`contracts-sheet-head-cell${activeColumn === index ? " is-active-column" : ""}`}>
                  <span>{c.label}</span>
                  <button
                    type="button"
                    className="contracts-sheet-resizer"
                    aria-label={`Redimensionner ${c.label}`}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      setResizing({
                        key: c.key,
                        startX: event.clientX,
                        startWidth: columnWidths[c.key]
                      });
                    }}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* New Rows */}
          {newRows.map(row => (
            <div key={row.id} className="contracts-sheet-row-wrap">
              {(() => {
                const hasValues = !isDraftEmpty(row.draft);
                let syncState: SyncState = "empty";
                let label = "Vide";

                if (savingRows[row.id]) {
                  syncState = "saving";
                  label = "Enregistrement en cours...";
                } else if (rowErrors[row.id]) {
                  syncState = "error";
                  label = `Erreur: ${rowErrors[row.id]}`;
                } else if (hasValues) {
                  syncState = "unsaved";
                  label = "Non synchronisé";
                }

                return (
              <div className="contracts-sheet-row-shell">
                {renderRowStatusIcon(syncState, label, {
                  onAddClick: savingRows[row.id] ? undefined : () => insertNewRowAfter(row.id),
                  addLabel: "Ajouter une ligne en dessous",
                  onDeleteClick: hasValues && !savingRows[row.id] ? () => clearNewRow(row.id) : undefined,
                  deleteLabel: "Effacer cette ligne"
                })}
                <IdentityCells gridTemplateColumns={gridTemplateColumns}>
                  <input
                    data-sheet-row={row.id}
                    data-sheet-col={0}
                    className="input contracts-sheet-input"
                    value={row.draft.nif}
                    placeholder="000-000-000-0"
                    onBeforeInput={e => prepareNifDigitOverwrite(e.currentTarget, (e.nativeEvent as InputEvent).data)}
                    onChange={e => {
                      const wasComplete = row.draft.nif.replace(/\D/g, "").length === 10;
                      const val = formatNifInputElement(e.currentTarget);
                      setNewRows(prev => prev.map(r => r.id === row.id ? { ...r, draft: { ...r.draft, nif: val } } : r));
                      if (!wasComplete) checkAutoNext(row.id, 0, "nif", val);
                    }}
                    onBlur={() => handleSaveNew(row.id)}
                    onKeyDown={e => handleGridArrowNavigation(e, row.id, 0)}
                  />
                  <input
                    data-sheet-row={row.id}
                    data-sheet-col={1}
                    className="input contracts-sheet-input"
                    value={row.draft.firstName}
                    placeholder="Prénom"
                    onChange={e => setNewRows(prev => prev.map(r => r.id === row.id ? { ...r, draft: { ...r.draft, firstName: e.target.value } } : r))}
                    onBlur={() => handleSaveNew(row.id)}
                    onKeyDown={e => handleGridArrowNavigation(e, row.id, 1)}
                  />
                  <input
                    data-sheet-row={row.id}
                    data-sheet-col={2}
                    className="input contracts-sheet-input"
                    value={row.draft.lastName}
                    placeholder="Nom"
                    onChange={e => setNewRows(prev => prev.map(r => r.id === row.id ? { ...r, draft: { ...r.draft, lastName: e.target.value } } : r))}
                    onBlur={() => handleSaveNew(row.id)}
                    onKeyDown={e => handleGridArrowNavigation(e, row.id, 2)}
                  />
                  <input
                    data-sheet-row={row.id}
                    data-sheet-col={3}
                    className="input contracts-sheet-input"
                    value={row.draft.gender}
                    placeholder="H / F"
                    onChange={e => {
                      const v = e.target.value.toUpperCase();
                      const gender = v.startsWith("F") ? "Femme" : v.startsWith("H") || v.startsWith("M") ? "Homme" : v;
                      setNewRows(prev => prev.map(r => r.id === row.id ? { ...r, draft: { ...r.draft, gender: gender as any } } : r));
                      checkAutoNext(row.id, 3, "gender", gender);
                    }}
                    onBlur={() => handleSaveNew(row.id)}
                    onKeyDown={e => {
                      if (e.key.toLowerCase() === "f") { 
                        e.preventDefault(); 
                        setNewRows(prev => prev.map(r => r.id === row.id ? { ...r, draft: { ...r.draft, gender: "Femme" } } : r)); 
                        checkAutoNext(row.id, 3, "gender", "Femme");
                      }
                      if (["h", "m"].includes(e.key.toLowerCase())) { 
                        e.preventDefault(); 
                        setNewRows(prev => prev.map(r => r.id === row.id ? { ...r, draft: { ...r.draft, gender: "Homme" } } : r)); 
                        checkAutoNext(row.id, 3, "gender", "Homme");
                      }
                      handleGridArrowNavigation(e, row.id, 3);
                    }}
                  />
                  <input
                    data-sheet-row={row.id}
                    data-sheet-col={4}
                    className="input contracts-sheet-input"
                    value={row.draft.ninu}
                    placeholder="NINU"
                    onChange={e => {
                      const val = formatNinuInput(e.target.value);
                      setNewRows(prev => prev.map(r => r.id === row.id ? { ...r, draft: { ...r.draft, ninu: val } } : r));
                      checkAutoNext(row.id, 4, "ninu", val);
                    }}
                    onBlur={() => handleSaveNew(row.id)}
                    onKeyDown={e => handleGridArrowNavigation(e, row.id, 4)}
                  />
                  <input
                    data-sheet-row={row.id}
                    data-sheet-col={5}
                    type="tel"
                    inputMode="tel"
                    className="input contracts-sheet-input"
                    value={row.draft.phone}
                    placeholder="Téléphone (facultatif)"
                    onChange={e => setNewRows(prev => prev.map(r => r.id === row.id ? { ...r, draft: { ...r.draft, phone: e.target.value } } : r))}
                    onBlur={() => handleSaveNew(row.id)}
                    onKeyDown={e => handleGridArrowNavigation(e, row.id, 5)}
                  />
                  <AutocompleteField
                    dataSheetRow={row.id}
                    dataSheetCol={6}
                    className="input contracts-sheet-input"
                    value={row.draft.address}
                    placeholder="Adresse"
                    onChange={val => setNewRows(prev => prev.map(r => r.id === row.id ? { ...r, draft: { ...r.draft, address: val } } : r))}
                    onBlur={() => handleSaveNew(row.id)}
                    onKeyDown={e => handleGridArrowNavigation(e, row.id, 6)}
                    items={addressItems}
                    pinCategory="address"
                  />
                </IdentityCells>
                <IdentityRowError error={rowErrors[row.id]} />
              </div>
                );
              })()}
            </div>
          ))}

          <div className="contracts-sheet-divider" role="separator">
            <span className="material-symbols-rounded">database</span>
            <strong>Fiches enregistrées</strong>
            <span><AnimatedCount value={filteredIdentities.length} /></span>
          </div>

          {/* Existing Rows (Paginated) */}
          <ResultRows>{paginatedIdentities.map(identity => {
            const isEditing = editingRowId === identity.nif;
            const draft = draftById[identity.nif] || toDraft(identity);
            const hasChanges = draftById[identity.nif] &&
              JSON.stringify(normalizeDraft(draft)) !== JSON.stringify(normalizeDraft(toDraft(identity)));
            const queued = syncByIdentity.has(identity);
            const syncError = syncByIdentity.get(identity);
            let syncState: SyncState = syncError ? "error" : queued ? "queued" : cloudEnabled ? "saved" : "local";
            let label = syncError || (queued ? "En attente de synchronisation" : cloudEnabled ? "Synchronisé sur le cloud" : "Sur cet appareil");

            if (savingRows[identity.nif]) {
              syncState = "saving";
              label = "Enregistrement en cours...";
            } else if (rowErrors[identity.nif]) {
              syncState = "error";
              label = `Erreur: ${rowErrors[identity.nif]}`;
            } else if (hasChanges) {
              syncState = "unsaved";
              label = "Modifications non enregistrées";
            }
            
            return (
              <ExistingIdentityRow key={identity.nif}
                identity={identity} workspaceId={workspaceId} saving={Boolean(savingRows[identity.nif])}
                syncState={syncState} label={label} error={rowErrors[identity.nif]} gridTemplateColumns={gridTemplateColumns}
                onEdit={setEditingRowId} onAttachments={setAttachmentIdentity} onDelete={deleteIdentity.mutate}
                onSave={isEditing ? () => handleSaveExisting(identity.nif) : undefined}
                onCancel={isEditing ? () => cancelEditing(identity.nif) : undefined}
              >
                {isEditing && (
                  <IdentityCells gridTemplateColumns={gridTemplateColumns}>
                    <input
                      data-sheet-row={identity.nif}
                      data-sheet-col={0}
                      className="input contracts-sheet-input editing"
                      value={draft.nif}
                      onBeforeInput={e => prepareNifDigitOverwrite(e.currentTarget, (e.nativeEvent as InputEvent).data)}
                      onChange={e => setExistingField(identity.nif, "nif", formatNifInputElement(e.currentTarget))}
                      onKeyDown={e => {
                        if (e.key === "Escape") cancelEditing(identity.nif);
                        handleGridArrowNavigation(e, identity.nif, 0);
                      }}
                    />
                    <input
                      data-sheet-row={identity.nif}
                      data-sheet-col={1}
                      className="input contracts-sheet-input editing"
                      value={draft.firstName}
                      onChange={e => setExistingField(identity.nif, "firstName", e.target.value)}
                      onKeyDown={e => {
                        if (e.key === "Escape") cancelEditing(identity.nif);
                        handleGridArrowNavigation(e, identity.nif, 1);
                      }}
                    />
                    <input
                      data-sheet-row={identity.nif}
                      data-sheet-col={2}
                      className="input contracts-sheet-input editing"
                      value={draft.lastName}
                      onChange={e => setExistingField(identity.nif, "lastName", e.target.value)}
                      onKeyDown={e => {
                        if (e.key === "Escape") cancelEditing(identity.nif);
                        handleGridArrowNavigation(e, identity.nif, 2);
                      }}
                    />
                    <input
                      data-sheet-row={identity.nif}
                      data-sheet-col={3}
                      className="input contracts-sheet-input editing"
                      value={draft.gender}
                      onChange={e => setExistingField(identity.nif, "gender", e.target.value)}
                      onKeyDown={e => {
                        if (e.key === "Escape") cancelEditing(identity.nif);
                        if (e.key.toLowerCase() === "f") { e.preventDefault(); setExistingField(identity.nif, "gender", "Femme"); }
                        if (["h", "m"].includes(e.key.toLowerCase())) { e.preventDefault(); setExistingField(identity.nif, "gender", "Homme"); }
                        handleGridArrowNavigation(e, identity.nif, 3);
                      }}
                    />
                    <input
                      data-sheet-row={identity.nif}
                      data-sheet-col={4}
                      className="input contracts-sheet-input editing"
                      value={draft.ninu}
                      onChange={e => setExistingField(identity.nif, "ninu", e.target.value)}
                      onKeyDown={e => {
                        if (e.key === "Escape") cancelEditing(identity.nif);
                        handleGridArrowNavigation(e, identity.nif, 4);
                      }}
                    />
                    <input
                      data-sheet-row={identity.nif}
                      data-sheet-col={5}
                      type="tel"
                      inputMode="tel"
                      className="input contracts-sheet-input editing"
                      value={draft.phone}
                      placeholder="Téléphone (facultatif)"
                      onChange={e => setExistingField(identity.nif, "phone", e.target.value)}
                      onKeyDown={e => {
                        if (e.key === "Escape") cancelEditing(identity.nif);
                        handleGridArrowNavigation(e, identity.nif, 5);
                      }}
                    />
                    <AutocompleteField
                      dataSheetRow={identity.nif}
                      dataSheetCol={6}
                      className="input contracts-sheet-input editing"
                      value={draft.address}
                      onChange={val => setExistingField(identity.nif, "address", val)}
                      onBlur={() => handleSaveExisting(identity.nif)}
                      onKeyDown={e => {
                        if (e.key === "Escape") cancelEditing(identity.nif);
                        handleGridArrowNavigation(e, identity.nif, 6);
                      }}
                      items={addressItems}
                      pinCategory="address"
                    />
                  </IdentityCells>
                )}
              </ExistingIdentityRow>
            );
          })}</ResultRows>

          {filteredIdentities.length === 0 && searchQuery.trim() !== "" && (
            <div className="empty-state contracts-sheet-empty-state">
              Aucun résultat pour "{searchQuery}"
            </div>
          )}
        </div>
      </div>

      <div className="contracts-sheet-footer">
        <div className="contracts-sheet-footer-count">
          <span className="contracts-sheet-footer-dot" />
          <strong><AnimatedCount value={filteredIdentities.length} /></strong> fiche{filteredIdentities.length > 1 ? "s" : ""}
          {searchQuery && <span>filtrée{filteredIdentities.length > 1 ? "s" : ""}</span>}
        </div>
        
        <div className="contracts-sheet-pagination">
          <div>
            Page <strong>{currentPage}</strong> sur {totalPages}
          </div>
          <div className="contracts-sheet-pagination-actions">
            <button 
              className="icon-btn contracts-sheet-page-btn"
              disabled={currentPage === 1}
              onClick={() => setCurrentPage(prev => prev - 1)}
              aria-label="Page précédente"
            >
              <span className="material-symbols-rounded">chevron_left</span>
            </button>
            <button 
              className="icon-btn contracts-sheet-page-btn"
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage(prev => prev + 1)}
              aria-label="Page suivante"
            >
              <span className="material-symbols-rounded">chevron_right</span>
            </button>
          </div>
        </div>
      </div>
      {attachmentIdentity && <PersonAttachmentsDialog person={{
        workspaceId: attachmentIdentity.workspace_id,
        applicantId: attachmentIdentity.id || attachmentIdentity.nif,
        nif: attachmentIdentity.nif,
        firstName: attachmentIdentity.prenom,
        lastName: attachmentIdentity.nom
      }} onClose={() => setAttachmentIdentity(null)} />}
    </div>
  );
}
