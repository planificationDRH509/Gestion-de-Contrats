import { fetchSupabaseFunction, useSupabaseRestriction } from "../../data/supabase/serviceRestriction";
import { useAuth } from "../auth/auth";
import { parseCommentArray, userComment, writeComments } from "../../lib/comments";
import { RestrictionWarning } from "../restrictions/RestrictionRegistry";
import { NifPrefixWarning } from "./NifPrefixWarning";
import { isContractCorrection, isCorrectionQueued } from "../../data/local/syncFailures";
import { ContractSyncIndicator } from "./ContractSyncIndicator";
import { syncSupabaseOutbox } from "../../data/supabase/supabaseProvider";
import { ContractMandateAlert } from "./ContractMandateAlert";
import { useMinisters } from "../settings/ministersApi";
import { findContractMinister } from "../../lib/ministers";
import { readCachedContracts } from "../../data/local/localContractRepository";
import { DiscardContractSyncButton } from "./DiscardContractSyncButton";
import { usePendingSync } from "../../lib/usePendingSync";
import { contractSyncInfo } from "../../data/local/outboxDependencies";
import { useSalaryGrid } from "../salary-grid/salaryGridApi";
import { approvedSalaries, genderedTitle, gridPositions, salaryOutsideGrid, type SalaryGridEntry } from "../salary-grid/salaryGrid";
import { Children, cloneElement, isValidElement, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./contractsSpreadsheet.css";
import { AutocompleteField, type AutocompleteItem } from "../../app/ui/AutocompleteField";
import { Contract, Gender } from "../../data/types";
import { identityDigits } from "../../data/contractIdentity";
import { createId } from "../../lib/uuid";
import { getContractFiscalYear } from "../../lib/contractDateFilters";
import { parseMoney, formatFirstName, formatLastName } from "../../lib/format";
import {
  formatNifInput,
  formatNifInputElement,
  prepareNifDigitOverwrite
} from "../../lib/nifInput";
import { numberToFrenchWords } from "../../lib/numberToFrenchWords";
import {
  formatInstitutionLocation,
  getInstitutionAddressRankingBoost,
  type InstitutionSuggestion,
  getLastChoice,
  learnSuggestions,
  saveLastChoice
} from "../../data/local/suggestionsDb";
import {
  useAddresses,
  useInstitutions,
} from "../settings/suggestionsApi";
import {
  useApplicantUpsert,
  useCreateContract,
  useUpdateContractComment,
  useUpdateContract,
  useContractsList,
  useDeleteContract,
  useImportApplicantMatches,
  lookupNif
} from "./contractsApi";
import {
  clearUnsavedDraft,
  loadDraftValue,
  saveUnsavedDraft,
  spreadsheetDraftKey
} from "./contractUnsavedDrafts";
import { getStoredFiscalYear } from "../settings/settingsApi";
import { ContractCommentModal } from "./ContractCommentModal";
import { contractAlertCount } from "../../lib/contractDocumentAlerts";
import { ContractAlertsDialog, SavedContractAlertsDialog, alertsMenuLabel } from "./ContractAlertsDialog";
import { SpreadsheetRowMenu } from "./SpreadsheetRowMenu";
import { TagBadge } from "./TagBadge";
import { useDossiersList } from "../dossiers/dossiersApi";
import { DossierSelectOptions } from "../dossiers/DossierSelectOptions";
import { ContractDossierBanner } from "./ContractDossierBanner";
import { ExistingContractActions } from "./ExistingContractActions";
import { existingContractUpdate } from "./existingContractEdit";
import {
  buildPositionSalaryItems,
  findFeaturedPositionSalaryItem,
} from "./positionSalarySuggestions";
import { areSpreadsheetDraftsEqual } from "./contractSpreadsheetDrafts";
import { getNextSpreadsheetCell } from "../../lib/spreadsheetNavigation";

import {
  SPREADSHEET_FIELDS, SpreadsheetHistory, normalizePastedValue,
  parseSpreadsheetClipboard, spreadsheetErrors,
  type SpreadsheetDraft, type SpreadsheetFieldKey, type SpreadsheetErrors,
  type SpreadsheetChange
} from "./spreadsheetEditing";

type SpreadsheetNewRow = {
  id: string;
  draft: SpreadsheetDraft;
};

type PendingCreation = {
  contractId: string;
  row: SpreadsheetNewRow;
  replacement?: SpreadsheetNewRow;
  year: string;
};

type CreationResult = { createdId: string } | { duplicate: Contract } | { error: string };
type SheetCreations = {
  pending: PendingCreation[];
  onResult?: (finished: PendingCreation[], result: CreationResult) => void;
};

// Switching to the form unmounts the sheet. Keep only active writes here,
// scoped to the same workspace, user and dossier as the recovery draft.
const runningCreations = new Map<string, SheetCreations>();

type SpreadsheetPersistedDraft = {
  newRows: SpreadsheetNewRow[];
  draftById: Record<string, SpreadsheetDraft>;
  correctionContractIds?: string[];
  stagedRowKeys?: string[];
  pastedRowKeys?: string[];
};

type SpreadsheetPreferences = {
  columnWidths: Partial<Record<SpreadsheetFieldKey, number>>;
  phoneVisible: boolean;
  defaultsOpen: boolean;
  recentOpen: boolean;
  useDefaultDossier: boolean;
  defaultDossierId: string;
  useDefaultDuration: boolean;
  defaultDuration: number;
  useDefaultAddress: boolean;
  defaultAddress: string;
  useDefaultAssignment: boolean;
  defaultAssignment: string;
  useDefaultComment: boolean;
  defaultComment: string;
};

type SpreadsheetColumn = {
  key: SpreadsheetFieldKey;
  label: string;
  width: number;
  min: number;
};

const COLUMNS: SpreadsheetColumn[] = [
  { key: "nif", label: "NIF", width: 152, min: 152 },
  { key: "firstName", label: "Prénom", width: 148, min: 120 },
  { key: "lastName", label: "Nom", width: 148, min: 120 },
  { key: "gender", label: "Sexe", width: 108, min: 96 },
  { key: "ninu", label: "NINU", width: 158, min: 132 },
  { key: "address", label: "Adresse", width: 220, min: 164 },
  { key: "position", label: "Poste", width: 206, min: 156 },
  { key: "assignment", label: "Affectation", width: 214, min: 164 },
  { key: "salaryNumber", label: "Salaire (HTG)", width: 146, min: 132 },
  { key: "durationMonths", label: "Mois", width: 80, min: 60 },
  { key: "phone", label: "Téléphone", width: 160, min: 152 }
];

const EMPTY_DRAFT: SpreadsheetDraft = {
  nif: "",
  firstName: "",
  lastName: "",
  gender: "",
  ninu: "",
  address: "",
  position: "",
  assignment: "",
  salaryNumber: "",
  salaryText: "",
  comment: "",
  durationMonths: "12"
};

const EMPTY_NEW_ROWS_COUNT = 3;
const EMPTY_SUGGESTIONS: never[] = [];
const STATUS_COLUMN_WIDTH = 30;
const ACTIONS_COLUMN_WIDTH = 28;

function duplicateStatus(contract: Contract, year: string) {
  return { type: "blocked" as const, contract, year, message: `Un contrat existe déjà pour ${year}.` };
}

type SheetAutocompleteProps = Omit<React.ComponentProps<typeof AutocompleteField>, "items">;

function AssignmentField({ address, institutions, ...props }: SheetAutocompleteProps & {
  address: string;
  institutions: InstitutionSuggestion[];
}) {
  const items = useMemo(() => institutions.map(institution => ({
    id: institution.id,
    label: institution.label,
    sublabel: formatInstitutionLocation(institution),
    rankingBoost: getInstitutionAddressRankingBoost(institution, address)
  })), [institutions, address]);
  return <AutocompleteField {...props} items={items} />;
}

function SalaryField({ position, grid, checkSalary, ...props }: SheetAutocompleteProps & {
  position: string;
  grid: SalaryGridEntry[];
  checkSalary: boolean;
}) {
  const salaries = useMemo(() => approvedSalaries(grid, position), [grid, position]);
  const items = useMemo(() => salaries.map(value => ({ id: String(value), label: String(value) })), [salaries]);
  const outsideGrid = checkSalary && salaryOutsideGrid(grid, position, parseMoney(props.value), salaries);
  return <AutocompleteField {...props} items={items} showAllOnFocus={items.length > 1} hasError={props.hasError || outsideGrid} />;
}

function SpreadsheetRow({ children, rowKey, columns, errors = {}, busy, locked, ...props }: React.HTMLAttributes<HTMLDivElement> & {
  rowKey: string;
  columns: SpreadsheetColumn[];
  errors?: SpreadsheetErrors;
  busy?: boolean;
  locked?: boolean;
}) {
  function decorate(child: React.ReactNode, index: number): React.ReactNode {
    if (!isValidElement<Record<string, unknown>>(child)) return child;
    const error = errors[columns[index].key];
    const description = error ? `sheet-error-${rowKey}-${index}` : undefined;
    if (child.type === "input" || child.type === "textarea") {
      return cloneElement(child, { "aria-label": columns[index].label, "aria-invalid": Boolean(error) || undefined, "aria-describedby": description, disabled: busy || (locked && index !== 0) });
    }
    if (child.type === AutocompleteField || child.type === AssignmentField || child.type === SalaryField) {
      return cloneElement(child, { ariaLabel: columns[index].label, ariaDescribedBy: description, hasError: Boolean(error) || child.props.hasError, disabled: busy || (locked && index !== 0) });
    }
    if (child.props.children) return cloneElement(child, {}, Children.map(child.props.children as React.ReactNode, nested => decorate(nested, index)));
    return child;
  }
  return (
    <div {...props}>
      {Children.toArray(children).map((child, index) => {
        const error = errors[columns[index].key];
        return <div key={columns[index].key} className={`contracts-sheet-cell ${error ? "has-error" : ""}`}
          data-field={columns[index].key}
          style={{ "--sheet-cell-bg": `var(--sheet-column-${index}, var(--sheet-row-bg))` } as React.CSSProperties}
          onClick={event => {
            if (!(event.target as HTMLElement).closest("input, textarea, button, [role=option]")) event.currentTarget.querySelector<HTMLElement>("[data-sheet-col]")?.focus();
          }}>
          {decorate(child, index)}
          {error && <span id={`sheet-error-${rowKey}-${index}`} className="sheet-cell-error">{error}</span>}
        </div>;
      })}
    </div>
  );
}

function SheetRowMessages({ nif, error, children }: { nif: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="sheet-row-messages">
      {error && <div className="contracts-sheet-inline-error">
        <span className="material-symbols-rounded" aria-hidden="true">error</span>
        {error}
      </div>}
      <RestrictionWarning nif={nif} />
      {children}
    </div>
  );
}

function handleGenderShortcut(
  event: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
  setGender: (value: Gender | "") => void
) {
  const key = event.key.toLowerCase();
  if (key === "f") {
    event.preventDefault();
    setGender("Femme");
  }
  if (key === "h" || key === "m") {
    event.preventDefault();
    setGender("Homme");
  }
}

type ExistingCellOptions = {
  visibleColumns: SpreadsheetColumn[];
  gridTemplateColumns: string;
  phoneVisible: boolean;
  addressItems: AutocompleteItem[];
  positionItems: AutocompleteItem[];
  femininePositionItems: AutocompleteItem[];
  featuredAddress?: AutocompleteItem;
  featuredPosition?: AutocompleteItem;
  featuredAssignment?: AutocompleteItem;
  allInstitutions: InstitutionSuggestion[];
  salaryGrid: SalaryGridEntry[];
  checkSalary: boolean;
};

type ExistingCellEvents = {
  edit: (id: string, key: SpreadsheetFieldKey, value: string) => void;
  save: (id: string) => void;
  position: (id: string, item: AutocompleteItem) => void;
  navigate: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>, rowKey: string, column: number) => void;
  verify: (nif: string) => void;
};

// A paste can leave hundreds of rows waiting. Typing in the next draft should
// not rebuild all of their cells on each keystroke.
const PendingContractCells = memo(function PendingContractCells({ job, columns, gridTemplateColumns }: {
  job: PendingCreation;
  columns: SpreadsheetColumn[];
  gridTemplateColumns: string;
}) {
  return (
    <SpreadsheetRow rowKey={getExistingRowKey(job.contractId)} columns={columns} busy
      className="contracts-sheet-row is-saving" style={{ gridTemplateColumns }}>
      {columns.map(({ key }) => (
        <input key={key} className="input contracts-sheet-input" value={job.row.draft[key] ?? ""} readOnly />
      ))}
    </SpreadsheetRow>
  );
});

const ExistingContractCells = memo(function ExistingContractCells({ contractId, draft, saving, options, errors, events }: {
  contractId: string;
  draft: SpreadsheetDraft;
  saving: boolean;
  options: ExistingCellOptions;
  errors: SpreadsheetErrors;
  events: React.MutableRefObject<ExistingCellEvents>;
}) {
  const {
    visibleColumns, gridTemplateColumns, phoneVisible, addressItems, positionItems, femininePositionItems,
    featuredAddress, featuredPosition, featuredAssignment, allInstitutions, salaryGrid, checkSalary
  } = options;
  const rowKey = getExistingRowKey(contractId);
  const change = (field: SpreadsheetFieldKey, value: string) => events.current.edit(contractId, field, value);
  const save = () => events.current.save(contractId);
  const canVerify = /infirmi|medecin|médecin|pharmacien|sage-femme|laboratoire/i.test(draft.position) && draft.nif.length >= 10;
  return (
    <SpreadsheetRow
      rowKey={rowKey}
      columns={visibleColumns}
      errors={errors}
      busy={saving}
      className={`contracts-sheet-row ${saving ? "is-saving" : ""}`}
      style={{ gridTemplateColumns }}
    >
      <div className="contracts-sheet-nif-field">
        <input
          data-sheet-row={rowKey}
          data-sheet-col={0}
          className="input contracts-sheet-input"
          style={{ "--sheet-input-trailing-space": canVerify ? "32px" : "10px" } as React.CSSProperties}
          value={draft.nif}
          placeholder="000-000-000-0"
          onBeforeInput={(event) => prepareNifDigitOverwrite(event.currentTarget, (event.nativeEvent as InputEvent).data)}
          onChange={(event) => change("nif", formatNifInputElement(event.currentTarget))}
          onKeyDown={(event) => events.current.navigate(event, rowKey, 0)}
          onBlur={save}
        />
        {canVerify && (
          <div className="contracts-sheet-nif-indicator">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                events.current.verify(draft.nif);
              }}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "4px",
                color: "var(--accent, #10b981)",
                transition: "transform 0.2s ease"
              }}
              onMouseOver={(e) => e.currentTarget.style.transform = "scale(1.2)"}
              onMouseOut={(e) => e.currentTarget.style.transform = "scale(1)"}
              title="Vérifier le permis MSPP"
            >
              <span className="material-symbols-rounded" style={{ fontSize: "18px" }}>verified_user</span>
            </button>
          </div>
        )}
      </div>
      <textarea
        rows={1}
        data-sheet-row={rowKey}
        data-sheet-col={1}
        className="input contracts-sheet-input contracts-sheet-input-multiline"
        value={draft.firstName}
        onChange={(event) =>
          change("firstName", event.target.value)
        }
        onKeyDown={(event) => events.current.navigate(event, rowKey, 1)}
        onBlur={save}
      />
      <textarea
        rows={1}
        data-sheet-row={rowKey}
        data-sheet-col={2}
        className="input contracts-sheet-input contracts-sheet-input-multiline"
        value={draft.lastName}
        onChange={(event) =>
          change("lastName", event.target.value)
        }
        onKeyDown={(event) => events.current.navigate(event, rowKey, 2)}
        onBlur={save}
      />
      <input
        data-sheet-row={rowKey}
        data-sheet-col={3}
        className="input contracts-sheet-input"
        value={draft.gender}
        placeholder="H / F"
        onChange={(event) => {
          const val = event.target.value.toUpperCase();
          if (val === "H" || val === "HOMME") change("gender", "Homme");
          else if (val === "F" || val === "FEMME") change("gender", "Femme");
          else change("gender", val);
        }}
        onKeyDown={(event) => {
          handleGenderShortcut(event, (value) =>
            change("gender", value)
          );
          events.current.navigate(event, rowKey, 3);
        }}
        onBlur={save}
      />
      <input
        data-sheet-row={rowKey}
        data-sheet-col={4}
        className="input contracts-sheet-input"
        value={draft.ninu}
        onChange={(event) =>
          change("ninu", event.target.value)
        }
        onKeyDown={(event) => events.current.navigate(event, rowKey, 4)}
        onBlur={save}
      />
      <AutocompleteField
        multiline
        dataSheetRow={rowKey}
        dataSheetCol={5}
        className="input contracts-sheet-input contracts-sheet-input-multiline"
        value={draft.address}
        onChange={(value) => change("address", value)}
        onKeyDown={(event) => events.current.navigate(event, rowKey, 5)}
        onBlur={save}
        items={addressItems}
        featuredItem={featuredAddress}
        pinCategory="address"
      />
      <AutocompleteField
        multiline
        dataSheetRow={rowKey}
        dataSheetCol={6}
        className="input contracts-sheet-input contracts-sheet-input-multiline"
        value={draft.position}
        onChange={(value) => change("position", value)}
        onSelect={(item) => events.current.position(contractId, item)}
        onKeyDown={(event) => events.current.navigate(event, rowKey, 6)}
        onBlur={save}
        items={draft.gender === "Femme" ? femininePositionItems : positionItems}
        featuredItem={featuredPosition}
        pinCategory="position"
      />
      <AssignmentField
        multiline
        dataSheetRow={rowKey}
        dataSheetCol={7}
        className="input contracts-sheet-input contracts-sheet-input-multiline"
        value={draft.assignment}
        onChange={(value) => change("assignment", value)}
        onKeyDown={(event) => events.current.navigate(event, rowKey, 7)}
        onBlur={save}
        address={draft.address} institutions={allInstitutions}
        featuredItem={featuredAssignment}
        pinCategory="assignment"
      />
      <SalaryField
        dataSheetRow={rowKey}
        dataSheetCol={8}
        className="input contracts-sheet-input"
        value={draft.salaryNumber}
        grid={salaryGrid} position={draft.position} checkSalary={checkSalary}
        placeholder="Ex: 45000"
        onChange={(value) =>
          change("salaryNumber", value)
        }
        onKeyDown={(event) => events.current.navigate(event, rowKey, 8)}
        onBlur={save}
      />
      <input
        data-sheet-row={rowKey}
        data-sheet-col={9}
        className="input contracts-sheet-input"
        value={draft.durationMonths}
        placeholder="12"
        inputMode="numeric"
        onChange={(event) => change("durationMonths", event.target.value)}
        onKeyDown={(event) => events.current.navigate(event, rowKey, 9)}
        onBlur={save}
      />
      {phoneVisible && <input
        type="tel"
        data-sheet-row={rowKey}
        data-sheet-col={10}
        className="input contracts-sheet-input"
        value={draft.phone ?? ""}
        onChange={event => change("phone", event.target.value)}
        onKeyDown={event => events.current.navigate(event, rowKey, 10)}
        onBlur={save}
      />}
    </SpreadsheetRow>
  );
}, (previous, next) =>
  previous.contractId === next.contractId && previous.options === next.options && previous.saving === next.saving &&
  previous.events === next.events && next.options.visibleColumns.every(({ key }) =>
    previous.draft[key] === next.draft[key] && previous.errors[key] === next.errors[key])
);

function DefaultDurationField({ value, disabled, onChange }: { value: number; disabled: boolean; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return <input aria-label="Durée par défaut (mois)" type="number" className="input defaults-input-mini" disabled={disabled}
    value={text} min={1} max={60} onChange={event => {
      setText(event.target.value);
      const number = event.target.valueAsNumber;
      if (Number.isInteger(number) && number >= 1 && number <= 60) onChange(number);
    }} onBlur={() => {
      const number = text.trim() ? Number(text) : value;
      const next = Number.isFinite(number) ? Math.min(60, Math.max(1, Math.round(number))) : value;
      setText(String(next));
      onChange(next);
    }} />;
}

function createEmptyDraft(): SpreadsheetDraft {
  return { ...EMPTY_DRAFT, durationMonths: getLastChoice("durationMonths") || "12" };
}

function createNewRow(): SpreadsheetNewRow {
  return {
    id: `new_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    draft: createEmptyDraft()
  };
}

function createDefaultNewRows(): SpreadsheetNewRow[] {
  return Array.from({ length: EMPTY_NEW_ROWS_COUNT }, () => createNewRow());
}

function getNewRowKey(rowId: string): string {
  return `newRow_${rowId}`;
}

function recoverInputRows(saved: SpreadsheetPersistedDraft | null, pending: PendingCreation[]) {
  const submitting = new Set(pending.map(job => job.row.id));
  const rows = saved?.newRows?.filter(row => !submitting.has(row.id));
  return rows?.length ? rows : createDefaultNewRows();
}

function removeSavedRowFromDraft(key: string, rowId: string) {
  const saved = loadDraftValue<SpreadsheetPersistedDraft>(key);
  if (!saved?.newRows?.some(row => row.id === rowId)) return;
  const newRows = saved.newRows.filter(row => row.id !== rowId);
  if (newRows.every(row => isDraftEmpty(row.draft)) && !Object.keys(saved.draftById).length) {
    clearUnsavedDraft(key);
    return;
  }
  const rowKey = getNewRowKey(rowId);
  saveUnsavedDraft(key, {
    ...saved, newRows,
    stagedRowKeys: saved.stagedRowKeys?.filter(value => value !== rowKey),
    pastedRowKeys: saved.pastedRowKeys?.filter(value => value !== rowKey)
  });
}

function getExistingRowKey(contractId: string): string {
  return `existingRow_${contractId}`;
}

type ContractsSpreadsheetViewProps = {
  workspaceId: string;
  userId: string;
  dossierScope?: string;
  initialDossierId?: string;
  onDossierChange?: (id: string) => void;
  contracts: Contract[];
  isLoading: boolean;
  canDelete: boolean;
  canEdit?: boolean;
  onEditingChange?: (value: boolean) => void;
  onPrintContract?: (contractId: string) => void;
  showToolbar?: boolean;
  controls?: React.ReactNode;
  zoomMode?: SpreadsheetZoomMode;
  zoomPercent?: number;
};

export type SpreadsheetZoomMode = "fit" | "custom";

function formatNinuInput(value: string): string {
  return value.replace(/\D/g, "").slice(0, 10);
}

function computeSalaryText(salaryNumber: string): string {
  const numeric = parseMoney(salaryNumber || "0");
  return numeric ? numberToFrenchWords(numeric).toUpperCase() : "";
}

function toContractDraft(contract: Contract, phone?: string): SpreadsheetDraft {
  return {
    nif: contract.nif ?? "",
    firstName: contract.firstName ?? "",
    lastName: contract.lastName ?? "",
    gender: contract.gender ?? "Homme",
    ninu: contract.ninu ?? "",
    address: contract.address ?? "",
    position: contract.position ?? "",
    assignment: contract.assignment || "",
    salaryNumber: contract.salaryNumber?.toString() || "",
    salaryText: contract.salaryText || "",
    comment: contract.commentaire || "",
    durationMonths: contract.durationMonths?.toString() || "12",
    phone
  };
}

function isDraftEmpty(draft: SpreadsheetDraft): boolean {
  return (
    !contractAlertCount(draft) &&
    !draft.nif.trim() &&
    !draft.firstName.trim() &&
    !draft.lastName.trim() &&
    !draft.ninu.trim() &&
    !draft.phone?.trim() &&
    !draft.position.trim() &&
    !draft.salaryNumber.trim()
  );
}

function normalizeDraft(draft: SpreadsheetDraft): SpreadsheetDraft {
  const salaryNumber = normalizePastedValue("salaryNumber", draft.salaryNumber);
  const salaryText = computeSalaryText(salaryNumber);
  return {
    documentAlerts: draft.documentAlerts,
    identifierAlerts: draft.identifierAlerts,
    nif: formatNifInput(draft.nif),
    firstName: formatFirstName(draft.firstName),
    lastName: formatLastName(draft.lastName),
    gender: draft.gender === "Femme" ? "Femme" : draft.gender === "Homme" ? "Homme" : "",
    ninu: formatNinuInput(draft.ninu),
    phone: draft.phone?.trim(),
    address: draft.address.trim(),
    position: draft.position.trim(),
    assignment: draft.assignment.trim(),
    salaryNumber,
    salaryText,
    comment: draft.comment.trim(),
    durationMonths: draft.durationMonths.trim() || "12"
  };
}

export function ContractsSpreadsheetView({
  workspaceId,
  userId,
  dossierScope = "",
  initialDossierId,
  onDossierChange,
  contracts,
  isLoading,
  canDelete,
  canEdit = false,
  onEditingChange,
  onPrintContract,
  showToolbar = true,
  controls,
  zoomMode = "custom",
  zoomPercent = 100
}: ContractsSpreadsheetViewProps) {
  const { user } = useAuth();
  const pendingSync = usePendingSync();
  const restricted = useSupabaseRestriction();
  const cloudEnabled = (import.meta.env.VITE_DATA_PROVIDER ?? "local") === "supabase";
  const createContract = useCreateContract();
  const updateContract = useUpdateContract();
  const updateContractComment = useUpdateContractComment();
  const upsertApplicant = useApplicantUpsert();
  const deleteContract = useDeleteContract();
  const { data: allAddresses = EMPTY_SUGGESTIONS } = useAddresses(workspaceId);
  const { entries, data: salaryGridData } = useSalaryGrid();
  const salaryGrid = entries.length ? entries : EMPTY_SUGGESTIONS;
  const allPositions = useMemo(() => gridPositions(salaryGrid), [salaryGrid]);
  const { data: allInstitutions = EMPTY_SUGGESTIONS } = useInstitutions(workspaceId);
  const unsavedDraftKey = spreadsheetDraftKey(workspaceId, userId, dossierScope);
  const draftHydratedRef = useRef(false);
  const preferencesKey = `${unsavedDraftKey}:preferences`;
  const preferences = useMemo(() => loadDraftValue<Partial<SpreadsheetPreferences>>(preferencesKey) ?? {}, [preferencesKey]);
  const [defaultsOpen, setDefaultsOpen] = useState(preferences.defaultsOpen ?? false);
  const [recentOpen, setRecentOpen] = useState(preferences.recentOpen ?? true);
  const [phoneVisible, setPhoneVisible] = useState(preferences.phoneVisible ?? false);
  const [activeColumn, setActiveColumn] = useState<number | null>(null);
  const visibleColumns = useMemo(() => COLUMNS.filter(column => column.key !== "phone" || phoneVisible), [phoneVisible]);
  const navigableColumnCount = visibleColumns.length;
  const [pasteError, setPasteError] = useState("");
  const [validatedRows, setValidatedRows] = useState<Set<string>>(new Set());
  const [stagedRowKeys, setStagedRowKeys] = useState<Set<string>>(() => new Set(loadDraftValue<SpreadsheetPersistedDraft>(unsavedDraftKey)?.stagedRowKeys ?? []));
  const stagedRowsRef = useRef(stagedRowKeys);
  const [pastedRowKeys, setPastedRowKeys] = useState<Set<string>>(() => new Set(loadDraftValue<SpreadsheetPersistedDraft>(unsavedDraftKey)?.pastedRowKeys ?? []));
  const pastedRowsRef = useRef(pastedRowKeys);
  function updatePastedRows(keys: Set<string>) {
    pastedRowsRef.current = keys;
    setPastedRowKeys(keys);
  }
  const history = useRef(new SpreadsheetHistory());
  const [, refreshHistory] = useState(0);
  const editSession = useRef(0);
  const nifRequestVersions = useRef<Record<string, number>>({});
  const [savingBatch, setSavingBatch] = useState(false);
  const { registry: ministerRegistry } = useMinisters();
  const currentMinister = ministerRegistry?.ministers.find(minister => minister.id === ministerRegistry.currentMinisterId);


  const [msppModalOpen, setMsppModalOpen] = useState(false);
  const [msppHtml, setMsppHtml] = useState("");
  const [msppLoading, setMsppLoading] = useState(false);
  const [msppNif, setMsppNif] = useState("");

  const [draftById, setDraftById] = useState<Record<string, SpreadsheetDraft>>(() => {
    const saved = loadDraftValue<SpreadsheetPersistedDraft>(unsavedDraftKey);
    return saved?.draftById ?? {};
  });
  const [returnedContractIds, setReturnedContractIds] = useState<string[]>(() => loadDraftValue<SpreadsheetPersistedDraft>(unsavedDraftKey)?.correctionContractIds ?? []);
  const creations = useMemo<SheetCreations>(() => runningCreations.get(unsavedDraftKey) ?? { pending: [] }, [unsavedDraftKey]);
  const [newRows, setNewRows] = useState(() => recoverInputRows(loadDraftValue(unsavedDraftKey), creations.pending));
  const [pendingCreations, setPendingCreations] = useState(creations.pending);
  const nextInputRef = useRef<string | null>(null);
  const [savingRows, setSavingRows] = useState<Record<string, boolean>>({});
  const [creatingRows, setCreatingRows] = useState<Record<string, boolean>>({});
  const creatingRowIdsRef = useRef<Set<string>>(new Set());
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [newRowErrors, setNewRowErrors] = useState<Record<string, string>>({});

  // ── Per-row NIF status for new rows ────────────────────────────────────────
  type NifRowStatus = ReturnType<typeof duplicateStatus> | { type: "renewal"; message: string };
  const [nifCheckingRows, setNifCheckingRows] = useState<Record<string, boolean>>({});
  const [nifLookups, setNifStatusByRow] = useState<Record<string, NifRowStatus>>({});
  // Keep edits separate from the new row, including its clipboard and undo state.
  const [inlineEdit, setInlineEdit] = useState<{
    rowId: string;
    contract: Contract;
    draft: SpreadsheetDraft;
    errors?: SpreadsheetErrors;
    initialPhone?: string;
  } | null>(null);
  const editing = !!inlineEdit;
  useEffect(() => { onEditingChange?.(editing); }, [onEditingChange, editing]);

  const { data: dossiers = [] } = useDossiersList(workspaceId);

  const [useDefaultDossier, setUseDefaultDossier] = useState(
    initialDossierId === undefined ? preferences.useDefaultDossier ?? false : Boolean(initialDossierId)
  );
  const [defaultDossierId, setDefaultDossierId] = useState(initialDossierId || preferences.defaultDossierId || "");
  const activeDossierId = useDefaultDossier ? defaultDossierId : "";
  const activeDossier = dossiers.find(dossier => dossier.id === activeDossierId);
  const recentDossierId = dossierScope && activeDossierId;

  const [useDefaultDuration, setUseDefaultDuration] = useState(preferences.useDefaultDuration ?? false);
  const [defaultDuration, setDefaultDuration] = useState<number>(() => {
    const last = getLastChoice("durationMonths");
    return preferences.defaultDuration ?? (last ? parseInt(last, 10) : 12);
  });

  // The directory can arrive after the sheet. Apply the folder duration once,
  // leaving subsequent manual overrides intact when the directory refreshes.
  const appliedDossier = useRef(preferences.useDefaultDossier ? preferences.defaultDossierId : "");
  useEffect(() => {
    if (!activeDossier || activeDossier.id === appliedDossier.current) return;
    appliedDossier.current = activeDossier.id;
    const duration = activeDossier.defaultDurationMonths;
    if (duration && duration >= 1 && duration <= 60) {
      setDefaultDuration(duration);
      setUseDefaultDuration(true);
    }
  }, [activeDossier]);

  const [useDefaultAddress, setUseDefaultAddress] = useState(preferences.useDefaultAddress ?? false);
  const [defaultAddress, setDefaultAddress] = useState<string>(() => preferences.defaultAddress ?? (getLastChoice("address") || ""));

  const [useDefaultAssignment, setUseDefaultAssignment] = useState(preferences.useDefaultAssignment ?? false);
  const [defaultAssignment, setDefaultAssignment] = useState<string>(() => preferences.defaultAssignment ?? (getLastChoice("assignment") || ""));

  const [useDefaultComment, setUseDefaultComment] = useState(preferences.useDefaultComment ?? false);
  const [defaultComment, setDefaultComment] = useState<string>(preferences.defaultComment ?? "");

  const [alertsContract, setAlertsContract] = useState<Contract | null>(null);
  const [alertsRowId, setAlertsRowId] = useState<string | null>(null);
  const [commentOpenContractId, setCommentOpenContractId] = useState<string | null>(null);
  const [newRowComment, setNewRowComment] = useState<{ id: string; value: string | null } | null>(null);
  const [columnWidths, setColumnWidths] = useState<Record<SpreadsheetFieldKey, number>>(
    () =>
      COLUMNS.reduce((acc, column) => {
        acc[column.key] = Math.max(column.min, Number(preferences.columnWidths?.[column.key]) || column.min);
        return acc;
      }, {} as Record<SpreadsheetFieldKey, number>)
  );
  useEffect(() => {
    saveUnsavedDraft(preferencesKey, {
      columnWidths, phoneVisible, defaultsOpen, recentOpen, useDefaultDossier, defaultDossierId,
      useDefaultDuration, defaultDuration, useDefaultAddress, defaultAddress,
      useDefaultAssignment, defaultAssignment, useDefaultComment, defaultComment
    } satisfies SpreadsheetPreferences);
  }, [preferencesKey, columnWidths, phoneVisible, defaultsOpen, recentOpen, useDefaultDossier, defaultDossierId, useDefaultDuration, defaultDuration, useDefaultAddress, defaultAddress, useDefaultAssignment, defaultAssignment, useDefaultComment, defaultComment]);

  const [resizing, setResizing] = useState<{
    key: SpreadsheetFieldKey;
    startX: number;
    startWidth: number;
    startZoom: number;
  } | null>(null);

  // ── MSPP Verification Fetch ──────────────────────────────────────────
  useEffect(() => {
    if (msppModalOpen && msppNif) {
      setMsppLoading(true);
      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mspp-verify-proxy-v2?nif=${msppNif.replace(/\D/g, "")}`;
      fetchSupabaseFunction(url)
        .then(res => res.text())
        .then(html => {
          setMsppHtml(html);
          setMsppLoading(false);
        })
        .catch(err => {
          setMsppHtml(`<p style="color:red;padding:20px">Erreur: ${err.message}</p>`);
          setMsppLoading(false);
        });
    }
  }, [msppModalOpen, msppNif]);

  const newRowsRef = useRef(newRows);
  const saveQueueRef = useRef<Record<string, Promise<void>>>({});
  const draftByIdRef = useRef(draftById);
  const contractsMapRef = useRef<Map<string, Contract>>(new Map());
  const sheetRootRef = useRef<HTMLDivElement | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const [sheetViewportWidth, setSheetViewportWidth] = useState(0);

  useEffect(() => {
    draftByIdRef.current = draftById;
  }, [draftById]);

  useLayoutEffect(() => {
    newRowsRef.current = newRows;
    if (nextInputRef.current) {
      const id = nextInputRef.current;
      nextInputRef.current = null;
      focusNewRowCell(id, 0);
    }
  }, [newRows]);

  const [createdContractIds, setCreatedContractIds] = useState<string[]>([]);
  const correctionItems = useMemo(() => pendingSync.filter(isCorrectionQueued), [pendingSync]);
  const cachedContracts = useMemo(() => readCachedContracts({ workspaceId, all: true }).items, [workspaceId, pendingSync, contracts, createdContractIds]);
  // Pasted and restored rows bypass input events. Check them against the same
  // workspace snapshot without running autofill over the user's draft.
  const fiscalYear = getStoredFiscalYear();
  const hasCompleteNif = newRows.some(row => identityDigits(row.draft.nif).length === 10);
  const { data: localContracts } = useContractsList(
    { workspaceId, all: true, fiscalYear, sort: "createdAt_desc" },
    { enabled: !cloudEnabled && hasCompleteNif }
  );
  const candidates = cloudEnabled ? cachedContracts : localContracts?.items;
  const duplicatesByNif = useMemo(() => {
    const index = new Map<string, Contract>();
    if (candidates && hasCompleteNif) {
      for (const contract of candidates) {
        if (contract.workspaceId !== workspaceId || getContractFiscalYear(contract) !== fiscalYear) continue;
        const nif = identityDigits(contract.nif || contract.applicantId);
        if (nif.length === 10 && !index.has(nif)) index.set(nif, contract);
      }
    }
    return index;
  }, [candidates, workspaceId, fiscalYear, hasCompleteNif]);
  const nifStatusByRow: Record<string, NifRowStatus> = {};
  for (const row of newRows) {
    const status = nifLookups[row.id];
    const contract = duplicatesByNif.get(identityDigits(row.draft.nif));
    if (contract) nifStatusByRow[row.id] = duplicateStatus(contract, fiscalYear);
    else if (status && (status.type !== "blocked" || status.year === fiscalYear)) nifStatusByRow[row.id] = status;
  }
  const correctionDrafts = returnedContractIds.length ? draftById : undefined;
  const savingCorrections = returnedContractIds.length ? savingRows : undefined;
  const hasUnsavedCorrection = useCallback((contract: Contract) => {
    const draft = correctionDrafts?.[contract.id];
    return returnedContractIds.includes(contract.id) && Boolean(savingCorrections?.[contract.id] || draft &&
      !areSpreadsheetDraftsEqual(normalizeDraft(draft), normalizeDraft({ ...toContractDraft(contract), phone: draft.phone })));
  }, [returnedContractIds, correctionDrafts, savingCorrections]);
  const visibleContracts = useMemo(() => {
    const rows = new Map(contracts.map(contract => [contract.id, contract]));
    const pendingIds = new Set(pendingSync.filter(item => item.workspaceId === workspaceId && item.type === "contract.create").map(item => item.payload.id));
    for (const contract of cachedContracts) {
      if (pendingIds.has(contract.id) || createdContractIds.includes(contract.id) || hasUnsavedCorrection(contract) || correctionItems.some(item => isContractCorrection(item, contract, userId))) rows.set(contract.id, contract);
    }
    return [...rows.values()]
      .filter(contract => !recentDossierId || contract.dossierId === recentDossierId)
      .filter(contract => contract.workspaceId === workspaceId && (contract.createdBy === userId || hasUnsavedCorrection(contract) || correctionItems.some(item => isContractCorrection(item, contract, userId))) && !contract.deletedAt)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [contracts, cachedContracts, createdContractIds, pendingSync, correctionItems, workspaceId, userId, hasUnsavedCorrection, recentDossierId]);

  const correctionContracts = useMemo(() => visibleContracts.filter(contract =>
    hasUnsavedCorrection(contract) || correctionItems.some(item => isContractCorrection(item, contract, userId))
  ), [visibleContracts, hasUnsavedCorrection, correctionItems, userId]);
  useEffect(() => {
    const returned = visibleContracts.filter(contract => correctionItems.some(item => isContractCorrection(item, contract, userId))).map(contract => contract.id);
    setReturnedContractIds(previous => returned.some(id => !previous.includes(id)) ? [...new Set([...previous, ...returned])] : previous);
  }, [visibleContracts, correctionItems, userId]);
  const correctionIds = useMemo(() => new Set(correctionContracts.map(contract => contract.id)), [correctionContracts]);
  const pendingIds = useMemo(() => new Set(pendingCreations.map(item => item.contractId)), [pendingCreations]);
  const recentContracts = useMemo(() => visibleContracts.filter(contract =>
    !correctionIds.has(contract.id) && !pendingIds.has(contract.id)
  ), [visibleContracts, correctionIds, pendingIds]);
  const syncByContract = useMemo(() => new Map(visibleContracts.map(contract =>
    [contract, contractSyncInfo(contract, pendingSync, cloudEnabled)]
  )), [visibleContracts, pendingSync, cloudEnabled]);

  const contractsMap = useMemo(
    () => new Map(visibleContracts.map((contract) => [contract.id, contract])),
    [visibleContracts]
  );

  const applicantNifs = useMemo(() => [
    ...visibleContracts.map(contract => contract.nif || contract.applicantId || "").filter(Boolean),
    ...newRows.map(row => row.draft.nif).filter(nif => identityDigits(nif).length === 10)
  ], [visibleContracts, newRows]);
  const applicantNinus = useMemo(() => visibleContracts.map(contract => contract.ninu || "").filter(Boolean), [visibleContracts]);
  const { data: matchedApplicants } = useImportApplicantMatches(workspaceId, applicantNifs, applicantNinus,
    phoneVisible || Object.values(draftById).some(draft => draft.phone !== undefined));
  const applicantPhones = useMemo(() => {
    const phones = new Map<string, string>();
    for (const applicant of matchedApplicants ?? []) {
      phones.set(applicant.id, applicant.phone ?? "");
      if (applicant.nif) phones.set(applicant.nif.replace(/\D/g, ""), applicant.phone ?? "");
      if (applicant.ninu) phones.set(`ninu:${applicant.ninu.replace(/\D/g, "")}`, applicant.phone ?? "");
    }
    return phones;
  }, [matchedApplicants]);

  function toDraft(contract: Contract): SpreadsheetDraft {
    return toContractDraft(contract, applicantPhones.get(contract.applicantId || "")
      ?? applicantPhones.get((contract.nif || "").replace(/\D/g, ""))
      ?? applicantPhones.get(`ninu:${(contract.ninu || "").replace(/\D/g, "")}`));
  }

  useEffect(() => {
    const previous = contractsMapRef.current;
    contractsMapRef.current = contractsMap;
    setDraftById(drafts => {
      let next = drafts;
      for (const [id, draft] of Object.entries(drafts)) {
        const before = previous.get(id), after = contractsMap.get(id);
        if (!before || !after || before === after) continue;
        const oldBase = toContractDraft(before), newBase = toContractDraft(after);
        for (const field of [...SPREADSHEET_FIELDS.filter(field => field !== "phone"), "comment", "salaryText"] as SpreadsheetFieldKey[]) {
          if (draft[field] === oldBase[field] && oldBase[field] !== newBase[field]) {
            if (next === drafts) next = { ...drafts };
            next[id] = { ...next[id], [field]: newBase[field] };
          }
        }
      }
      return next;
    });
  }, [contractsMap]);

  useEffect(() => {
    draftHydratedRef.current = false;
    const saved = loadDraftValue<SpreadsheetPersistedDraft>(unsavedDraftKey);
    setDraftById(saved?.draftById ?? {});
    setReturnedContractIds(saved?.correctionContractIds ?? []);
    const staged = new Set(saved?.stagedRowKeys ?? []);
    updatePastedRows(new Set(saved?.pastedRowKeys ?? []));
    stagedRowsRef.current = staged;
    setStagedRowKeys(staged);
    setValidatedRows(new Set(staged));
    history.current = new SpreadsheetHistory();
    setNifStatusByRow({});
    setNifCheckingRows({});
    nifRequestVersions.current = {};

    setNewRows(recoverInputRows(saved, creations.pending));
    setPendingCreations(creations.pending);
    const timeoutId = window.setTimeout(() => {
      draftHydratedRef.current = true;
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [unsavedDraftKey, creations]);

  useEffect(() => {
    if (!draftHydratedRef.current || !workspaceId || !userId) return;

    const nonEmptyRows = newRows.filter((row) => !isDraftEmpty(normalizeDraft(row.draft)));
    const changedDraftById = Object.fromEntries(
      Object.entries(draftById).filter(([contractId, draft]) => {
        // The local projection changes before IndexedDB commits. Keep the
        // recovery draft until the save promise confirms durable storage.
        if (savingRows[contractId]) return true;
        const contract = contractsMap.get(contractId);
        if (!contract) return true;
        const base = toDraft(contract);
        return !areSpreadsheetDraftsEqual(normalizeDraft({ ...base, ...draft, phone: draft.phone ?? base.phone }), normalizeDraft(base));
      })
    ) as Record<string, SpreadsheetDraft>;

    if (!pendingCreations.length && nonEmptyRows.length === 0 && Object.keys(changedDraftById).length === 0) {
      clearUnsavedDraft(unsavedDraftKey);
      return;
    }

    saveUnsavedDraft<SpreadsheetPersistedDraft>(unsavedDraftKey, {
      // Keep submitted values recoverable until the local write has committed.
      newRows: [...pendingCreations.map(item => item.row), ...newRows],
      draftById: changedDraftById,
      correctionContractIds: returnedContractIds.filter(id => id in changedDraftById),
      stagedRowKeys: [...stagedRowKeys],
      pastedRowKeys: [...pastedRowKeys]
    });
  }, [contractsMap, applicantPhones, draftById, newRows, pendingCreations, stagedRowKeys, pastedRowKeys, unsavedDraftKey, userId, workspaceId, returnedContractIds, savingRows]);

  useEffect(() => {
    if (!resizing) return;

    const onMouseMove = (event: MouseEvent) => {
      const column = COLUMNS.find((item) => item.key === resizing.key);
      if (!column) return;
      const nextWidth = Math.max(column.min, resizing.startWidth + (event.clientX - resizing.startX) / resizing.startZoom);
      setColumnWidths((prev) => ({
        ...prev,
        [resizing.key]: nextWidth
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

  const activeDefaults = {
    address: useDefaultAddress ? defaultAddress : "",
    assignment: useDefaultAssignment ? defaultAssignment : "",
    comment: useDefaultComment ? defaultComment : "",
    durationMonths: useDefaultDuration ? String(defaultDuration) : ""
  };
  const previousDefaults = useRef({ ...activeDefaults, durationMonths: "" });
  useEffect(() => {
    const previous = previousDefaults.current;
    const next = {
      address: useDefaultAddress ? defaultAddress : "",
      assignment: useDefaultAssignment ? defaultAssignment : "",
      comment: useDefaultComment ? defaultComment : "",
      durationMonths: useDefaultDuration ? String(defaultDuration) : ""
    };
    previousDefaults.current = next;
    setNewRows(rows => rows.map(row => {
      if (!isDraftEmpty(row.draft)) return row;
      const draft = { ...row.draft };
      for (const field of ["address", "assignment", "comment", "durationMonths"] as const) {
        const inherited = !draft[field] || draft[field] === previous[field] || (field === "durationMonths" && !previous[field] && Boolean(next[field]) && draft[field] === createEmptyDraft().durationMonths);
        if (inherited) draft[field] = next[field] || (field === "durationMonths" ? createEmptyDraft().durationMonths : "");
      }
      return { ...row, draft };
    }));
  }, [useDefaultAddress, defaultAddress, useDefaultAssignment, defaultAssignment, useDefaultComment, defaultComment, useDefaultDuration, defaultDuration]);

  const featuredAddress = useMemo(() => {
    const last = getLastChoice("address");
    return last ? { id: `last_address_${last}`, label: last } : undefined;
  }, []);

  const positionItems = useMemo(
    () => buildPositionSalaryItems(allPositions),
    [allPositions]
  );

  const femininePositionItems = useMemo(
    () => buildPositionSalaryItems(gridPositions(salaryGrid, "Femme")),
    [salaryGrid]
  );

  const featuredPosition = useMemo(() => {
    return findFeaturedPositionSalaryItem(
      positionItems,
      getLastChoice("position"),
      getLastChoice("positionSalary")
    );
  }, [positionItems]);

  const featuredAssignment = useMemo(() => {
    const last = getLastChoice("assignment");
    return last ? { id: `last_assignment_${last}`, label: last } : undefined;
  }, []);

  const addressItems: AutocompleteItem[] = useMemo(() => {
    return allAddresses.map((address) => ({ id: address.id, label: address.label }));
  }, [allAddresses]);

  const gridTemplateColumns = useMemo(
    () => visibleColumns.map((column) => `${columnWidths[column.key]}px`).join(" "),
    [columnWidths, visibleColumns]
  );

  const totalWidth = useMemo(
    () => visibleColumns.reduce((total, column) => total + columnWidths[column.key], 0),
    [columnWidths, visibleColumns]
  );
  const sheetGridWidth = totalWidth + STATUS_COLUMN_WIDTH + ACTIONS_COLUMN_WIDTH;
  const effectiveZoom = useMemo(() => {
    if (zoomMode !== "fit") {
      return Math.max(0.5, Math.min(2, zoomPercent / 100));
    }
    if (!sheetViewportWidth) return 1;
    // Keep the text legible on narrow screens and scroll the remaining columns.
    const minimum = sheetViewportWidth < 900 ? 0.9 : 0.35;
    return Math.max(minimum, Math.min(1, sheetViewportWidth / sheetGridWidth));
  }, [sheetGridWidth, sheetViewportWidth, zoomMode, zoomPercent]);
  const identityWidth = STATUS_COLUMN_WIDTH + ACTIONS_COLUMN_WIDTH +
    columnWidths.nif + columnWidths.firstName + columnWidths.lastName;
  const freezeIdentity = sheetViewportWidth - identityWidth * effectiveZoom >= 150;

  const rowOrder = [
    ...newRows.map(row => getNewRowKey(row.id)),
    ...correctionContracts.map(contract => getExistingRowKey(contract.id)),
    ...(recentOpen ? recentContracts.map(contract => getExistingRowKey(contract.id)) : [])
  ];

  const sheetBusy = savingBatch || Object.values(creatingRows).some(Boolean) || Object.values(savingRows).some(Boolean);
  const pastedCount = newRows.filter(row => pastedRowKeys.has(getNewRowKey(row.id)) && !isDraftEmpty(row.draft)).length + [...pastedRowKeys].filter(key => key.startsWith("existingRow_")).length;

  function markStaged(keys: string[], staged = true) {
    const next = new Set(stagedRowsRef.current);
    keys.forEach(key => staged ? next.add(key) : next.delete(key));
    stagedRowsRef.current = next;
    setStagedRowKeys(next);
    if (!staged) {
      const pasted = new Set(pastedRowsRef.current);
      keys.forEach(key => pasted.delete(key));
      updatePastedRows(pasted);
    }
  }

  function recordChanges(changes: SpreadsheetChange[], rowKey: string, columnIndex: number, group?: string, pasted?: boolean) {
    const recorded = changes.map(change => ({ ...change, wasPasted: pastedRowsRef.current.has(change.rowKey), isPasted: pasted ?? pastedRowsRef.current.has(change.rowKey) }));
    history.current.record({ changes: recorded, focus: { rowKey, columnIndex }, group });
    refreshHistory(value => value + 1);
    return recorded;
  }

  function forgetHistory(rowKey: string) {
    history.current.forget(rowKey);
    markStaged([rowKey], false);
    refreshHistory(value => value + 1);
  }

  function applyChanges(changes: SpreadsheetChange[], reverse = false) {
    const pasted = new Set(pastedRowsRef.current);
    let rows = [...newRowsRef.current];
    const drafts = { ...draftByIdRef.current };
    for (const change of changes) {
      const value = reverse ? change.before : change.after;
      if (change.wasPasted !== undefined || change.isPasted !== undefined) {
        if (reverse ? change.wasPasted : change.isPasted) pasted.add(change.rowKey);
        else pasted.delete(change.rowKey);
      }
      if (change.rowKey.startsWith("newRow_")) {
        const id = change.rowKey.slice("newRow_".length);
        nifRequestVersions.current[id] = (nifRequestVersions.current[id] ?? 0) + 1;
        const index = rows.findIndex(row => row.id === id);
        if (!value) rows = rows.filter(row => row.id !== id);
        else if (index < 0) rows.push({ id, draft: value });
        else rows[index] = { id, draft: value };
      } else {
        const id = change.rowKey.slice("existingRow_".length);
        if (value) drafts[id] = value;
        else delete drafts[id];
      }
    }
    updatePastedRows(pasted);
    newRowsRef.current = rows;
    draftByIdRef.current = drafts;
    setNewRows(rows);
    setDraftById(drafts);
    const touchedIds = new Set(changes.filter(change => change.rowKey.startsWith("newRow_")).map(change => change.rowKey.slice("newRow_".length)));
    setNifStatusByRow(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => !touchedIds.has(id))));
    setNifCheckingRows(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => !touchedIds.has(id))));
    setRowErrors(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => !changes.some(change => change.rowKey === getExistingRowKey(id)))));
    setNewRowErrors(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => !touchedIds.has(id))));
  }

  function restoreHistory(redo: boolean) {
    if (editing || sheetBusy || creatingRowIdsRef.current.size) return;
    const edit = redo ? history.current.redo() : history.current.undo();
    if (!edit) return;
    editSession.current++;
    applyChanges(edit.changes, !redo);
    const keys = edit.changes.map(change => change.rowKey);
    markStaged(keys);
    setValidatedRows(previous => new Set([...previous, ...keys]));
    refreshHistory(value => value + 1);
    setPasteError("");
    if (edit.focus.rowKey.startsWith("existingRow_")) setRecentOpen(true);
    window.requestAnimationFrame(() => focusGridCell(edit.focus.rowKey, Math.min(edit.focus.columnIndex, navigableColumnCount - 1)));
  }

  function fieldErrors(rowKey: string, draft: SpreadsheetDraft): SpreadsheetErrors {
    if (rowKey.startsWith("newRow_") && isDraftEmpty(draft)) return {};
    const errors = validatedRows.has(rowKey) || stagedRowKeys.has(rowKey) ? spreadsheetErrors(draft) : {};
    if (rowKey.startsWith("newRow_")) {
      const id = rowKey.slice("newRow_".length);
      const status = nifStatusByRow[id];
      if (status?.type === "blocked") errors.nif = status.message;
      const nif = draft.nif.replace(/\D/g, "");
      if (nif.length === 10 && (newRows.some(row => row.id !== id && identityDigits(row.draft.nif) === nif) ||
        pendingCreations.some(item => item.year === fiscalYear && identityDigits(item.row.draft.nif) === nif))) {
        errors.nif = "Ce NIF est présent dans une autre ligne de saisie.";
      }
    }
    return errors;
  }

  function validateRow(rowKey: string, draft: SpreadsheetDraft, focus = true) {
    const errors = { ...spreadsheetErrors(draft), ...fieldErrors(rowKey, draft) };
    setValidatedRows(previous => new Set(previous).add(rowKey));
    const first = visibleColumns.findIndex(column => errors[column.key]);
    if (first < 0) return true;
    if (focus) {
      if (rowKey.startsWith("existingRow_")) setRecentOpen(true);
      window.requestAnimationFrame(() => focusGridCell(rowKey, first));
    }
    return false;
  }

  function handleSheetPaste(event: React.ClipboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    const rowKey = target.dataset.sheetRow;
    const columnIndex = Number(target.dataset.sheetCol);
    if (!rowKey || !Number.isInteger(columnIndex)) return;
    const text = event.clipboardData.getData("text/plain");
    if (!/[\t\r\n]/.test(text)) return;
    event.preventDefault();
    if (sheetBusy) return;
    try {
      const matrix = parseSpreadsheetClipboard(text);
      if (!matrix.length) return;
      if (matrix.some(row => row.length + columnIndex > visibleColumns.length)) {
        throw new Error("Le collage dépasse la dernière colonne. Sélectionnez sa cellule de départ.");
      }
      const isNew = rowKey.startsWith("newRow_");
      const keys = isNew ? newRowsRef.current.map(row => getNewRowKey(row.id)) : visibleContracts.map(contract => getExistingRowKey(contract.id));
      const start = keys.indexOf(rowKey);
      if (start < 0) return;
      if (inlineEdit && keys.slice(start, start + matrix.length).includes(getNewRowKey(inlineEdit.rowId))) return;
      if (!isNew && start + matrix.length > keys.length) throw new Error("Le collage dépasse les contrats affichés. Collez les nouveaux contrats dans les lignes de saisie.");
      const changes = matrix.map((cells, offset): SpreadsheetChange => {
        const key = keys[start + offset] ?? getNewRowKey(createNewRow().id);
        const existing = isNew ? newRowsRef.current.find(row => getNewRowKey(row.id) === key)?.draft : draftByIdRef.current[key.slice("existingRow_".length)] ?? toDraft(contractsMap.get(key.slice("existingRow_".length))!);
        const after = { ...(existing ?? buildResetDraft()) };
        cells.forEach((value, index) => { after[visibleColumns[columnIndex + index].key] = normalizePastedValue(visibleColumns[columnIndex + index].key, value); });
        after.salaryText = computeSalaryText(after.salaryNumber);
        after.position = genderedTitle(salaryGrid, after.position, after.gender);
        return { rowKey: key, before: existing ?? null, after };
      });
      editSession.current++;
      const recorded = recordChanges(changes, rowKey, columnIndex, undefined, true);
      applyChanges(recorded);
      markStaged(changes.map(change => change.rowKey));
      setValidatedRows(previous => new Set([...previous, ...changes.map(change => change.rowKey)]));
      setPasteError("");
    } catch (error) { setPasteError(error instanceof Error ? error.message : "Collage impossible."); }
  }

  async function savePastedRows() {
    const rows = newRowsRef.current.filter(row => pastedRowsRef.current.has(getNewRowKey(row.id)) && !isDraftEmpty(row.draft));
    const existingIds = [...pastedRowsRef.current].filter(key => key.startsWith("existingRow_")).map(key => key.slice("existingRow_".length));
    let firstInvalid: { rowKey: string; draft: SpreadsheetDraft } | undefined;
    for (const row of rows) {
      const rowKey = getNewRowKey(row.id);
      if (!validateRow(rowKey, row.draft, false)) firstInvalid ??= { rowKey, draft: row.draft };
    }
    for (const id of existingIds) {
      const draft = draftByIdRef.current[id];
      if (draft && !validateRow(getExistingRowKey(id), draft, false)) firstInvalid ??= { rowKey: getExistingRowKey(id), draft };
    }
    if (firstInvalid) { validateRow(firstInvalid.rowKey, firstInvalid.draft); return; }
    if (existingIds.length) setSavingBatch(true);
    try {
      if (rows.length && (!rows.every(canSubmitRow) || !(await submitNewRows(rows, "firstEmpty")))) return;
      for (const id of existingIds) {
        if (!(await saveExistingRow(id))) return;
      }
      if (!rows.length) {
        const next = newRowsRef.current.find(row => isDraftEmpty(row.draft));
        if (next) focusNewRowCell(next.id, 0);
      }
    } finally { if (existingIds.length) setSavingBatch(false); }
  }

  function isHorizontalBoundaryReached(
    event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ): boolean {
    if (
      !(event.currentTarget instanceof HTMLInputElement) &&
      !(event.currentTarget instanceof HTMLTextAreaElement)
    ) {
      return true;
    }
    if (event.currentTarget.selectionStart === null || event.currentTarget.selectionEnd === null) {
      return true;
    }
    const { selectionStart, selectionEnd, value } = event.currentTarget;
    if (event.key === "ArrowLeft") {
      return selectionStart === 0 && selectionEnd === 0;
    }
    if (event.key === "ArrowRight") {
      return selectionStart === value.length && selectionEnd === value.length;
    }
    return true;
  }

  function focusGridCell(rowKey: string, columnIndex: number) {
    const selector = `[data-sheet-row="${rowKey}"][data-sheet-col="${columnIndex}"]`;
    const target = sheetRootRef.current?.querySelector<HTMLElement>(selector);
    if (!target) return;
    target.focus();
  }

  function focusNewRowCell(rowId: string, columnIndex: number) {
    focusGridCell(getNewRowKey(rowId), columnIndex);
  }

  const activeDefaultCount = [useDefaultDossier, useDefaultDuration, useDefaultAddress, useDefaultAssignment, useDefaultComment].filter(Boolean).length;
  function missingDefaultsChanges(): SpreadsheetChange[] {
    return newRowsRef.current.filter(row => !isDraftEmpty(row.draft)).flatMap(row => {
      const after = { ...row.draft };
      for (const field of ["address", "assignment", "comment", "durationMonths"] as const) {
        if (!after[field].trim() && activeDefaults[field]) after[field] = activeDefaults[field];
      }
      return JSON.stringify(after) === JSON.stringify(row.draft) ? [] : [{ rowKey: getNewRowKey(row.id), before: row.draft, after }];
    });
  }
  function completeDraftDefaults() {
    const changes = missingDefaultsChanges();
    if (!changes.length || sheetBusy) return;
    recordChanges(changes, changes[0].rowKey, 0);
    applyChanges(changes);
    markStaged(changes.map(change => change.rowKey));
  }
  function disableDefaults() {
    toggleDefaultDossier(false);
    setUseDefaultDuration(false);
    setUseDefaultAddress(false);
    setUseDefaultAssignment(false);
    setUseDefaultComment(false);
  }
  function toggleDefaultDossier(enabled: boolean) {
    setUseDefaultDossier(enabled);
    onDossierChange?.(enabled ? defaultDossierId : "");
  }
  function chooseDefaultDossier(id: string) {
    setDefaultDossierId(id);
    onDossierChange?.(id);
  }

  function buildResetDraft(durationValue?: string): SpreadsheetDraft {
    const nextDraft = createEmptyDraft();
    if (useDefaultAddress) nextDraft.address = defaultAddress;
    if (useDefaultAssignment) nextDraft.assignment = defaultAssignment;
    if (useDefaultComment) nextDraft.comment = defaultComment;
    if (useDefaultDuration) nextDraft.durationMonths = String(defaultDuration);
    else if (durationValue) nextDraft.durationMonths = durationValue;
    return nextDraft;
  }

  function clearNewRow(rowId: string) {
    const currentRow = newRowsRef.current.find((row) => row.id === rowId);
    const resetDraft = buildResetDraft(currentRow?.draft.durationMonths);
    if (currentRow) recordChanges([{ rowKey: getNewRowKey(rowId), before: currentRow.draft, after: resetDraft }], getNewRowKey(rowId), 0, undefined, false);
    nifRequestVersions.current[rowId] = (nifRequestVersions.current[rowId] ?? 0) + 1;
    markStaged([getNewRowKey(rowId)], false);
    setValidatedRows(previous => { const next = new Set(previous); next.delete(getNewRowKey(rowId)); return next; });
    setNewRows((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, draft: resetDraft } : row))
    );
    setNewRowErrors((prev) => {
      if (!prev[rowId]) return prev;
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    setNifStatusByRow((prev) => {
      if (!prev[rowId]) return prev;
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    setNifCheckingRows((prev) => {
      if (!prev[rowId]) return prev;
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    window.requestAnimationFrame(() => {
      focusNewRowCell(rowId, 0);
    });
  }

  function insertNewRowAfter(rowId: string) {
    const insertedRow = createNewRow();
    insertedRow.draft = buildResetDraft();
    recordChanges([{ rowKey: getNewRowKey(insertedRow.id), before: null, after: insertedRow.draft }], getNewRowKey(rowId), 0);
    setNewRows((prev) => {
      const index = prev.findIndex((row) => row.id === rowId);
      if (index < 0) return [...prev, insertedRow];
      return [...prev.slice(0, index + 1), insertedRow, ...prev.slice(index + 1)];
    });
    window.requestAnimationFrame(() => {
      focusNewRowCell(insertedRow.id, 0);
    });
  }

  function handleGridArrowNavigation(
    event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
    rowKey: string,
    columnIndex: number
  ) {
    if (event.defaultPrevented) return;

    if (visibleColumns[columnIndex]?.key === "durationMonths" && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      const current = Number(event.currentTarget.value);
      const base = Number.isFinite(current) && current >= 1 ? Math.round(current) : 1;
      const next = String(Math.min(60, Math.max(1, base + (event.key === "ArrowUp" ? 1 : -1))));
      if (next === event.currentTarget.value) return;
      if (rowKey.startsWith("newRow_")) {
        setNewField(rowKey.slice("newRow_".length), "durationMonths", next);
      } else {
        setExistingField(rowKey.slice("existingRow_".length), "durationMonths", next);
      }
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      if (rowKey.startsWith("newRow_") && columnIndex === navigableColumnCount - 1) {
        void maybeCreateFromNewRow(rowKey.slice("newRow_".length));
        return;
      }
      const nextCell = getNextSpreadsheetCell(
        rowOrder,
        rowKey,
        columnIndex,
        navigableColumnCount
      );
      if (nextCell) {
        window.requestAnimationFrame(() => {
          focusGridCell(nextCell.rowKey, nextCell.columnIndex);
        });
      }
      return;
    }

    if (
      event.key !== "ArrowUp" &&
      event.key !== "ArrowDown" &&
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight"
    ) {
      return;
    }

    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && !isHorizontalBoundaryReached(event)) {
      return;
    }

    const currentRowIndex = rowOrder.indexOf(rowKey);
    if (currentRowIndex < 0) return;

    let nextRowIndex = currentRowIndex;
    let nextColumnIndex = columnIndex;

    if (event.key === "ArrowUp") {
      nextRowIndex = Math.max(0, currentRowIndex - 1);
    } else if (event.key === "ArrowDown") {
      nextRowIndex = Math.min(rowOrder.length - 1, currentRowIndex + 1);
    } else if (event.key === "ArrowLeft") {
      nextColumnIndex = Math.max(0, columnIndex - 1);
    } else if (event.key === "ArrowRight") {
      nextColumnIndex = Math.min(navigableColumnCount - 1, columnIndex + 1);
    }

    if (nextRowIndex === currentRowIndex && nextColumnIndex === columnIndex) return;

    event.preventDefault();
    window.requestAnimationFrame(() => {
      focusGridCell(rowOrder[nextRowIndex], nextColumnIndex);
    });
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
        focusNewRowCell(rowId, colIndex + 1);
      });
    }
  }

  function getRowDraft(contract: Contract): SpreadsheetDraft {
    const base = toDraft(contract);
    const draft = draftById[contract.id];
    return draft ? { ...base, ...draft, phone: draft.phone ?? base.phone } : base;
  }

  function editedDraft(source: SpreadsheetDraft, key: SpreadsheetFieldKey, value: string): SpreadsheetDraft {
    const next = { ...source };
    if (key === "nif") next.nif = formatNifInput(value);
    else if (key === "ninu") next.ninu = formatNinuInput(value);
    else if (key !== "salaryText") next[key] = value;
    if (key === "salaryNumber") next.salaryText = computeSalaryText(value);
    if (key === "gender" || key === "position") next.position = genderedTitle(salaryGrid, next.position, next.gender);
    return next;
  }

  function setExistingField(contractId: string, key: SpreadsheetFieldKey, value: string) {
    const contract = contractsMapRef.current.get(contractId);
    const base = contract ? toDraft(contract) : EMPTY_DRAFT;
    const draft = draftByIdRef.current[contractId];
    const source = draft ? { ...base, ...draft, phone: draft.phone ?? base.phone } : base;
    const next = editedDraft(source, key, value);
    const rowKey = getExistingRowKey(contractId);
    recordChanges([{ rowKey, before: source, after: next }], rowKey, Math.max(0, SPREADSHEET_FIELDS.indexOf(key)), `${rowKey}:${editSession.current}`);
    const drafts = { ...draftByIdRef.current, [contractId]: next };
    draftByIdRef.current = drafts;
    setDraftById(drafts);
    setRowErrors(previous => ({ ...previous, [contractId]: "" }));
  }

  function setNewField(rowId: string, key: SpreadsheetFieldKey, value: string) {
    if (inlineEdit?.rowId === rowId) {
      setInlineEdit(current => current?.rowId === rowId
        ? { ...current, draft: editedDraft(current.draft, key, value), errors: undefined }
        : current);
      setNewRowErrors(previous => ({ ...previous, [rowId]: "" }));
      return;
    }
    if (nifStatusByRow[rowId]?.type === "blocked" && key !== "nif") return;
    const row = newRowsRef.current.find(item => item.id === rowId);
    if (!row) return;
    const next = editedDraft(row.draft, key, value);
    const rowKey = getNewRowKey(rowId);
    recordChanges([{ rowKey, before: row.draft, after: next }], rowKey, Math.max(0, SPREADSHEET_FIELDS.indexOf(key)), `${rowKey}:${editSession.current}`);
    const rows = newRowsRef.current.map(item => item.id === rowId ? { ...item, draft: next } : item);
    newRowsRef.current = rows;
    setNewRows(rows);
    if (key === "nif") {
      nifRequestVersions.current[rowId] = (nifRequestVersions.current[rowId] ?? 0) + 1;
      setNifStatusByRow(previous => { const next = { ...previous }; delete next[rowId]; return next; });
      setNifCheckingRows(previous => ({ ...previous, [rowId]: false }));
    }
    setNewRowErrors(previous => ({ ...previous, [rowId]: "" }));
  }

  function applyPositionSelection(contractId: string, item: AutocompleteItem) {
    const selectedItem = positionItems.find((candidate) => candidate.id === item.id);
    setExistingField(contractId, "position", item.label);
    if (selectedItem?.salaryNumber !== undefined) {
      setExistingField(contractId, "salaryNumber", String(selectedItem.salaryNumber));
    }
  }

  function applyNewPositionSelection(rowId: string, item: AutocompleteItem) {
    const selectedItem = positionItems.find((candidate) => candidate.id === item.id);
    setNewField(rowId, "position", item.label);
    if (selectedItem?.salaryNumber !== undefined) {
      setNewField(rowId, "salaryNumber", String(selectedItem.salaryNumber));
    }
  }

  // ── NIF lookup for new rows ───────────────────────────────────────────
  async function handleNewRowNifComplete(rowId: string, nifFormatted: string, autofill = true) {
    if (!workspaceId) return;
    const beforeLookup = newRowsRef.current.find(row => row.id === rowId)?.draft;
    const version = (nifRequestVersions.current[rowId] ?? 0) + 1;
    nifRequestVersions.current[rowId] = version;
    const stillCurrent = () => nifRequestVersions.current[rowId] === version && newRowsRef.current.some(row => row.id === rowId && row.draft.nif === nifFormatted);
    setNifCheckingRows(previous => ({ ...previous, [rowId]: true }));
    try {
      const { identification, contracts: matches } = await lookupNif(nifFormatted, workspaceId);
      if (!stillCurrent()) return;
      const fiscalYear = getStoredFiscalYear();
      const duplicate = matches.find(contract => contract.annee_fiscale === fiscalYear);
      if (duplicate) {
        setNifStatusByRow(previous => ({ ...previous, [rowId]: duplicateStatus(duplicate.contract, fiscalYear) }));
        return;
      }
      if (!autofill) return;
      const row = newRowsRef.current.find(item => item.id === rowId)!;
      const next = { ...row.draft };
      const fillIfUnchanged = (field: SpreadsheetFieldKey, value: string) => {
        if (row.draft[field] === beforeLookup?.[field]) next[field] = value;
      };
      if (identification) {
        fillIfUnchanged("firstName", identification.prenom);
        fillIfUnchanged("lastName", identification.nom);
        fillIfUnchanged("address", identification.adresse);
        if (identification.ninu) fillIfUnchanged("ninu", identification.ninu);
        if (identification.telephone != null && !row.draft.phone?.trim()) fillIfUnchanged("phone", identification.telephone);
        if (["Homme", "Femme"].includes(identification.sexe ?? "")) fillIfUnchanged("gender", identification.sexe!);
      }
      const latest = matches[0];
      if (latest) {
        fillIfUnchanged("position", latest.titre);
        fillIfUnchanged("assignment", latest.lieu_affectation);
        if (latest.salaire_en_chiffre != null) fillIfUnchanged("salaryNumber", latest.salaire_en_chiffre.toString());
        next.salaryText = computeSalaryText(next.salaryNumber);
        setNifStatusByRow(previous => ({ ...previous, [rowId]: { type: "renewal", message: `Renouvellement — ${latest.annee_fiscale}` } }));
      }
      if (JSON.stringify(next) !== JSON.stringify(row.draft)) {
        recordChanges([{ rowKey: getNewRowKey(rowId), before: row.draft, after: next }], getNewRowKey(rowId), 0);
        const rows = newRowsRef.current.map(item => item.id === rowId ? { ...item, draft: next } : item);
        newRowsRef.current = rows;
        setNewRows(rows);
      }
    } catch {
      // A failed suggestion lookup leaves manual entry available; saving checks again.
    } finally {
      if (stillCurrent()) setNifCheckingRows(previous => ({ ...previous, [rowId]: false }));
    }
  }

  function queueExistingSave(contractId: string) {
    if (pastedRowsRef.current.has(getExistingRowKey(contractId))) return;
    const chain = saveQueueRef.current[contractId] ?? Promise.resolve();
    saveQueueRef.current[contractId] = chain
      .then(async () => {
        if (!pastedRowsRef.current.has(getExistingRowKey(contractId))) await saveExistingRow(contractId);
      })
      .catch(() => {
      });
  }

  async function saveExistingRow(contractId: string) {
    const contract = contractsMapRef.current.get(contractId);
    if (!contract || !workspaceId) return;

    const submittedDraft = draftByIdRef.current[contractId];
    const baseDraft = normalizeDraft(toDraft(contract));
    const editedDraft = normalizeDraft({ ...baseDraft, ...draftByIdRef.current[contractId], phone: draftByIdRef.current[contractId]?.phone ?? baseDraft.phone });
    if (!validateRow(getExistingRowKey(contractId), draftByIdRef.current[contractId] ?? baseDraft, false)) return false;

    if (areSpreadsheetDraftsEqual(editedDraft, baseDraft)) {
      forgetHistory(getExistingRowKey(contractId));
      setRowErrors((prev) => {
        if (!prev[contractId]) return prev;
        const next = { ...prev };
        delete next[contractId];
        return next;
      });
      return true;
    }

    setSavingRows((prev) => ({ ...prev, [contractId]: true }));

    try {
      const salaryNumberValue = parseMoney(editedDraft.salaryNumber);

      saveLastChoice("address", editedDraft.address);
      saveLastChoice("position", editedDraft.position);
      saveLastChoice("positionSalary", editedDraft.salaryNumber);
      saveLastChoice("assignment", editedDraft.assignment);
      void learnSuggestions(
        editedDraft.address,
        editedDraft.position,
        editedDraft.assignment,
        salaryNumberValue
      );

      const formattedFirstName = formatFirstName(editedDraft.firstName);
      const formattedLastName = formatLastName(editedDraft.lastName);

      const applicant = {
        id: contract.applicantId || contract.nif || undefined,
        workspaceId,
        gender: editedDraft.gender as Gender,
        firstName: formattedFirstName,
        lastName: formattedLastName,
        nif: editedDraft.nif || null,
        ninu: editedDraft.ninu || null,
        ...(editedDraft.phone !== undefined ? { phone: editedDraft.phone || null } : {}),
        address: editedDraft.address
      };

      await updateContract.mutateAsync({
        id: contract.id,
        workspaceId,
        applicant,
        dossierId: contract.dossierId ?? null,
        status: contract.status,
        gender: editedDraft.gender as Gender,
        firstName: formattedFirstName,
        lastName: formattedLastName,
        nif: editedDraft.nif || null,
        ninu: editedDraft.ninu || null,
        address: editedDraft.address,
        position: genderedTitle(salaryGrid, editedDraft.position, editedDraft.gender),
        assignment: editedDraft.assignment,
        salaryNumber: salaryNumberValue,
        salaryText: editedDraft.salaryText,
        durationMonths: parseInt(editedDraft.durationMonths) || 12
      });

      saveLastChoice("durationMonths", editedDraft.durationMonths);

      setNewRows((prev) => prev.map((item) => {
        if (isDraftEmpty(normalizeDraft(item.draft))) {
           return {
             ...item,
             draft: {
               ...item.draft,
               durationMonths: useDefaultDuration ? String(defaultDuration) : editedDraft.durationMonths
             }
           };
        }
        return item;
      }));

      forgetHistory(getExistingRowKey(contractId));
      setDraftById(prev => prev[contractId] !== submittedDraft ? prev : { ...prev, [contractId]: editedDraft });
      setRowErrors((prev) => {
        if (!prev[contractId]) return prev;
        const next = { ...prev };
        delete next[contractId];
        return next;
      });
      return true;
    } catch (error) {
      console.error(error);
      setRowErrors((prev) => ({
        ...prev,
        [contractId]:
          error instanceof Error
            ? error.message
            : "Impossible d'enregistrer la ligne."
      }));
      return false;
    } finally {
      setSavingRows((prev) => {
        const next = { ...prev };
        delete next[contractId];
        return next;
      });
    }
  }

  async function saveInlineEdit() {
    if (!inlineEdit || !canEdit || !userId || inlineEdit.contract.workspaceId !== workspaceId) return;
    const { rowId, draft, contract, initialPhone } = inlineEdit;
    if (creatingRowIdsRef.current.has(rowId)) return;
    const errors = spreadsheetErrors(draft);
    const first = visibleColumns.findIndex(column => errors[column.key]);
    if (first >= 0) {
      setInlineEdit({ ...inlineEdit, errors });
      focusNewRowCell(rowId, first);
      return;
    }
    creatingRowIdsRef.current.add(rowId);
    setCreatingRows(previous => ({ ...previous, [rowId]: true }));
    try {
      const update = await existingContractUpdate(contract, {
        ...draft, salaryNumber: normalizePastedValue("salaryNumber", draft.salaryNumber),
        durationMonths: Number(draft.durationMonths)
      }, draft.phone !== initialPhone ? draft.phone : undefined);
      if (update) await updateContract.mutateAsync(update);
      setInlineEdit(null);
      const key = getNewRowKey(rowId);
      // Resume the original entry without leaving a second saveable copy of this NIF.
      const source = newRowsRef.current.find(row => row.id === rowId);
      if (source) applyChanges([{ rowKey: key, before: source.draft, after: { ...source.draft, nif: "" } }]);
      forgetHistory(key);
      setValidatedRows(previous => { const next = new Set(previous); next.delete(key); return next; });
      window.requestAnimationFrame(() => focusNewRowCell(rowId, 0));
    } catch (error) {
      setNewRowErrors(previous => ({ ...previous, [rowId]: error instanceof Error ? error.message : "Impossible de modifier le contrat." }));
    } finally {
      creatingRowIdsRef.current.delete(rowId);
      setCreatingRows(previous => ({ ...previous, [rowId]: false }));
    }
  }

  function canSubmitRow({ id }: SpreadsheetNewRow) {
    return !creatingRowIdsRef.current.has(id) && inlineEdit?.rowId !== id &&
      !nifCheckingRows[id] && nifStatusByRow[id]?.type !== "blocked";
  }

  function maybeCreateFromNewRow(
    rowId: string,
    draftOverride: Partial<SpreadsheetDraft> = {},
    focusNext = true
  ) {
    const row = newRowsRef.current.find((item) => item.id === rowId);
    if (!row || !canSubmitRow(row)) return;
    const draft = { ...row.draft, ...draftOverride };

    if (isDraftEmpty(normalizeDraft(draft))) {
      setNewRowErrors((prev) => {
        if (!prev[rowId]) return prev;
        const next = { ...prev };
        delete next[rowId];
        return next;
      });
      return;
    }

    if (!validateRow(getNewRowKey(rowId), draft)) return;
    return submitNewRows([{ id: rowId, draft }], focusNext ? "next" : "none");
  }

  async function submitNewRows(submitted: SpreadsheetNewRow[], focus: "firstEmpty" | "next" | "none") {
    if (!workspaceId || !userId) return false;
    if (activeDossierId && !activeDossier) {
      setNewRowErrors(prev => ({ ...prev, [submitted[0].id]: "Ce dossier n’est plus disponible." }));
      return false;
    }

    // Detach the submitted rows before the first lookup. A cache notification
    // can then never match the new contract against its own input, even on blur.
    const jobs = submitted.map((row, index): PendingCreation => ({
      contractId: createId(), row, year: fiscalYear,
      replacement: index < EMPTY_NEW_ROWS_COUNT ? { ...createNewRow(), draft: buildResetDraft(row.draft.durationMonths) } : undefined
    }));
    const byId = new Map(jobs.map(job => [job.row.id, job]));
    const currentIndex = newRowsRef.current.findIndex(row => row.id === submitted[0].id);
    const rows = newRowsRef.current.flatMap(row => {
      const job = byId.get(row.id);
      return job ? job.replacement ?? [] : row;
    });
    const emptyCount = rows.filter(row => isDraftEmpty(row.draft)).length;
    for (let i = emptyCount; i < EMPTY_NEW_ROWS_COUNT || (focus === "next" && !rows[currentIndex + 1]); i++) {
      rows.push({ ...createNewRow(), draft: buildResetDraft(submitted[0].draft.durationMonths) });
    }
    for (const row of submitted) history.current.forget(getNewRowKey(row.id));
    setNewRowErrors(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => !byId.has(id))));
    if (focus === "next") nextInputRef.current = rows[currentIndex + 1].id;
    if (focus === "firstEmpty") nextInputRef.current = rows.find(row => isDraftEmpty(row.draft))!.id;
    newRowsRef.current = rows;
    setNewRows(rows);
    creations.pending = [...jobs, ...creations.pending];
    runningCreations.set(unsavedDraftKey, creations);
    setPendingCreations(creations.pending);
    setRecentOpen(true);

    for (const [index, job] of jobs.entries()) {
      const result = await persistCreation(job);
      const saved = "createdId" in result;
      const finished = saved ? [job] : jobs.slice(index);
      creations.pending = creations.pending.filter(item => saved ? item !== job : !byId.has(item.row.id));
      if (!creations.pending.length) runningCreations.delete(unsavedDraftKey);
      if (creations.onResult) creations.onResult(finished, result);
      else if (saved) removeSavedRowFromDraft(unsavedDraftKey, job.row.id);
      if (!saved) return false;
    }
    return true;
  }

  useLayoutEffect(() => {
    creations.onResult = (finished, result) => {
      const { row: { id }, year } = finished[0];
      setPendingCreations(creations.pending);
      if ("createdId" in result) {
        const key = getNewRowKey(id);
        if (!draftHydratedRef.current) removeSavedRowFromDraft(unsavedDraftKey, id);
        setCreatedContractIds(previous => [...previous, result.createdId]);
        markStaged([key], false);
        setValidatedRows(previous => { const next = new Set(previous); next.delete(key); return next; });
        setNifStatusByRow(previous => { const next = { ...previous }; delete next[id]; return next; });
        return;
      }
      if ("duplicate" in result) setNifStatusByRow(previous => ({ ...previous, [id]: duplicateStatus(result.duplicate, year) }));
      else setNewRowErrors(previous => ({ ...previous, [id]: result.error }));

      // Roll back only untouched slots. A new edit, even a partial one, has
      // its own object and keeps its values, history and focus.
      const restored = [...newRowsRef.current];
      for (const { row, replacement } of finished) {
        const slot = replacement ? restored.indexOf(replacement) : -1;
        if (slot < 0) restored.push(row);
        else {
          if (document.activeElement?.getAttribute("data-sheet-row") === getNewRowKey(restored[slot].id)) nextInputRef.current = row.id;
          restored[slot] = row;
        }
      }
      newRowsRef.current = restored;
      setNewRows(restored);
    };
    return () => { delete creations.onResult; };
  }, [creations, unsavedDraftKey]);

  async function persistCreation({ row, contractId, year }: PendingCreation): Promise<CreationResult> {
    try {
      const candidate = normalizeDraft(row.draft);
      const matches = await lookupNif(candidate.nif, workspaceId);
      const duplicate = matches.contracts.find(contract => contract.annee_fiscale === year);
      if (duplicate) return { duplicate: duplicate.contract };
      const salaryNumberValue = parseMoney(candidate.salaryNumber);

      saveLastChoice("address", candidate.address);
      saveLastChoice("position", candidate.position);
      saveLastChoice("positionSalary", candidate.salaryNumber);
      saveLastChoice("assignment", candidate.assignment);
      void learnSuggestions(
        candidate.address,
        candidate.position,
        candidate.assignment,
        salaryNumberValue
      );

      const formattedFirstName = formatFirstName(candidate.firstName);
      const formattedLastName = formatLastName(candidate.lastName);

      const applicant = await upsertApplicant.mutateAsync({
        queueLocally: true,
        workspaceId,
        createdBy: userId,
        gender: candidate.gender as Gender,
        firstName: formattedFirstName,
        lastName: formattedLastName,
        nif: candidate.nif || null,
        ninu: candidate.ninu || null,
        ...(candidate.phone !== undefined ? { phone: candidate.phone || null } : {}),
        address: candidate.address
      });

      const created = await createContract.mutateAsync({
        id: contractId,
        annee_fiscale: year,
        workspaceId,
        createdBy: userId,
        applicantId: applicant.id,
        dossierId: activeDossierId || null,
        status: "saisie",
        gender: candidate.gender as Gender,
        firstName: formattedFirstName,
        lastName: formattedLastName,
        nif: candidate.nif || null,
        ninu: candidate.ninu || null,
        address: candidate.address,
        position: genderedTitle(salaryGrid, candidate.position, candidate.gender),
        assignment: candidate.assignment,
        salaryNumber: salaryNumberValue,
        salaryText: candidate.salaryText,
        durationMonths: parseInt(candidate.durationMonths) || 12,
        documentAlerts: candidate.documentAlerts,
        identifierAlerts: candidate.identifierAlerts,
        commentaire: newRowComments(candidate.comment)
      });

      saveLastChoice("durationMonths", candidate.durationMonths);
      return { createdId: created.id };
    } catch (error) {
      console.error(error);
      return { error: error instanceof Error ? error.message : "Impossible de créer le contrat." };
    }
  }

  // New-row defaults are plain user input. Comments already saved in a
  // draft retain their individual IDs and original dates through creation.
  function newRowComments(value: string) {
    if (!value.trim()) return null;
    const stored = parseCommentArray(value);
    if (stored?.length && stored.every(entry => entry.authorId === userId)) return value;
    return writeComments([userComment(value, user ?? { id: userId })]);
  }

  async function saveComment(expected: Contract, commentaire: string | null) {
    await updateContractComment.mutateAsync({ expected, commentaire });
    const draft = draftByIdRef.current[expected.id];
    if (draft) {
      const drafts = { ...draftByIdRef.current, [expected.id]: { ...draft, comment: commentaire ?? "" } };
      draftByIdRef.current = drafts;
      setDraftById(drafts);
    }
  }

  type SyncState = "saved" | "saving" | "unsaved" | "error" | "empty" | "queued" | "local";

  function renderRowStatusIcon(
    rowKey: string,
    syncState: SyncState,
    label: string,
    options: {
      contract?: Contract;
      showCommentButton?: boolean;
      hasComment?: boolean;
      alertsCount?: number;
      onAlertsClick?: () => void;
      onCommentClick?: () => void;
      onAddClick?: () => void;
      addLabel?: string;
      onSaveClick?: () => void;
      saveLabel?: string;
      onDeleteClick?: () => void;
      deleteLabel?: string;
    }
  ) {
    const statuses = {
      empty: { icon: "radio_button_unchecked", color: "empty" },
      saved: { icon: "check_circle", color: "saved" },
      saving: { icon: "sync", color: "pending" },
      queued: { icon: "cloud_upload", color: "pending" },
      local: { icon: "devices", color: "pending" },
      unsaved: { icon: "edit", color: "unsaved" },
      error: { icon: "error", color: "error" }
    };
    const status = statuses[syncState];
    const actions = [];
    const contractId = options.contract?.id;
    if (contractId && onPrintContract) actions.push({ icon: "print", label: "Imprimer le contrat", onClick: () => onPrintContract(contractId) });
    if (options.onAlertsClick) actions.push({ icon: "warning", label: alertsMenuLabel(options.alertsCount), onClick: options.onAlertsClick });
    if (options.onCommentClick) actions.push({ icon: "chat_bubble", label: options.hasComment ? "Voir ou modifier le commentaire" : "Ajouter un commentaire", onClick: options.onCommentClick });
    actions.push({ icon: phoneVisible ? "visibility_off" : "phone", label: phoneVisible ? "Masquer le téléphone" : "Afficher le téléphone", onClick: () => setPhoneVisible(visible => !visible) });
    if (options.onAddClick) actions.push({ icon: "add", label: options.addLabel ?? "Ajouter une ligne en dessous", onClick: options.onAddClick });
    if (options.onSaveClick) actions.push({ icon: "check", label: options.saveLabel ?? "Enregistrer cette ligne", onClick: options.onSaveClick });
    if (options.onDeleteClick) actions.push({ icon: "delete", label: options.deleteLabel ?? "Supprimer ce contrat", onClick: options.onDeleteClick, danger: true });

    return <>
      <div className={`contracts-sheet-state-cell ${status.color}`} title={label} aria-label={label}>
        {options.contract && correctionIds.has(options.contract.id) ? <ContractSyncIndicator
          contract={options.contract} pending={pendingSync} online={navigator.onLine && !restricted} cloudEnabled={cloudEnabled}
          onRetry={syncSupabaseOutbox}
        /> : <span aria-hidden="true" className={`material-symbols-rounded contracts-sheet-state-status-icon ${syncState === "saving" ? "is-spinning" : ""}`}>{status.icon}</span>}
        {Boolean(options.alertsCount) && <span className="material-symbols-rounded sheet-alert-mark" role="img"
          aria-label={alertsMenuLabel(options.alertsCount)} title={alertsMenuLabel(options.alertsCount)}>warning</span>}
      </div>
      <SpreadsheetRowMenu rowKey={rowKey} hasComment={options.hasComment} actions={actions}>
        {cloudEnabled && options.contract && <DiscardContractSyncButton contract={options.contract} pending={pendingSync} online={navigator.onLine && !restricted} menuItem />}
      </SpreadsheetRowMenu>
    </>;
  }

  function syncFieldErrors(contract: Contract, draft: SpreadsheetDraft): SpreadsheetErrors {
    const errors: SpreadsheetErrors = {};
    for (const item of correctionItems.filter(item => item.lastError && isContractCorrection(item, contract, userId))) {
      const fields = [...(item.conflict?.fields ?? [])];
      // Highlight only fields actually named by the rejection, without guessing.
      if (!fields.length) {
        const message = item.lastError ?? "";
        if (/\bNINU\b/i.test(message)) fields.push("ninu");
        else if (/\bNIF\b/i.test(message)) fields.push("nif");
        if (/salaire|salary|salaire_en_chiffre/i.test(message)) fields.push("salaryNumber");
        if (/durée|duration|duree_contrat/i.test(message)) fields.push("durationMonths");
      }
      for (const field of fields) {
        const key = (field === "commentaire" ? "comment" : field) as SpreadsheetFieldKey;
        if (SPREADSHEET_FIELDS.includes(key) && draft[key] === toDraft(contract)[key]) errors[key] = item.lastError!;
      }
    }
    return errors;
  }

  const checkSalary = salaryGridData !== undefined;
  const existingCellOptions = useMemo(() => ({
    visibleColumns, gridTemplateColumns, phoneVisible, addressItems, positionItems, femininePositionItems,
    featuredAddress, featuredPosition, featuredAssignment, allInstitutions, salaryGrid, checkSalary
  }), [visibleColumns, gridTemplateColumns, phoneVisible, addressItems, positionItems, femininePositionItems,
    featuredAddress, featuredPosition, featuredAssignment, allInstitutions, salaryGrid, checkSalary]);

  const cellEvents: ExistingCellEvents = {
    edit: setExistingField,
    save: queueExistingSave,
    position: applyPositionSelection,
    navigate: handleGridArrowNavigation,
    verify: nif => { setMsppNif(nif); setMsppModalOpen(true); }
  };
  // Even an untouched row must navigate and save against the latest committed sheet.
  const existingCellEvents = useRef(cellEvents);
  useLayoutEffect(() => { existingCellEvents.current = cellEvents; });

  function renderExistingRows(rows: Contract[]) {
    return rows.map((contract) => {
      const rowKey = getExistingRowKey(contract.id);
      const draft = getRowDraft(contract);
      const rowError = rowErrors[contract.id];
      const saving = Boolean(savingRows[contract.id]);
      const hasChanges = draftById[contract.id] && !areSpreadsheetDraftsEqual(normalizeDraft(draft), normalizeDraft(toDraft(contract)));

      const info = syncByContract.get(contract)!;
      let syncState: SyncState = info.error ? "error" : info.pending ? "queued" : cloudEnabled ? "saved" : "local";
      let label = info.error || info.label;

      if (saving) {
        syncState = "saving";
        label = "Enregistrement en cours...";
      } else if (rowError || Object.keys(fieldErrors(rowKey, draft)).length) {
        syncState = "error";
        label = rowError || Object.values(fieldErrors(rowKey, draft))[0] || "Erreur de saisie";
      } else if (hasChanges) {
        syncState = "unsaved";
        label = "Modifications non enregistrées";
      }

      return (
        <div key={contract.id} className={`contracts-sheet-row-wrap ${correctionIds.has(contract.id) ? "contracts-sheet-row-correction" : ""}`}>
          <div className={`contracts-sheet-row-shell ${saving ? "is-saving" : ""}`}>
            {renderRowStatusIcon(
              rowKey,
              syncState,
              label,
              {
                contract,
                onSaveClick: correctionIds.has(contract.id) ? () => { void saveExistingRow(contract.id); } : undefined,
                showCommentButton: true,
                hasComment: Boolean(contract.commentaire?.trim()),
                alertsCount: contractAlertCount(contract),
                onAlertsClick: (canEdit || contractAlertCount(contract)) && !saving ? () => setAlertsContract(contract) : undefined,
                onCommentClick: () => setCommentOpenContractId(contract.id),
                onDeleteClick: canDelete
                  ? () => {
                      if (window.confirm("Supprimer ce contrat ?")) {
                        deleteContract.mutate({ id: contract.id, workspaceId });
                      }
                    }
                  : undefined
              }
            )}
            <ExistingContractCells
              contractId={contract.id} draft={draft} saving={saving} options={existingCellOptions}
              errors={{ ...syncFieldErrors(contract, draft), ...fieldErrors(rowKey, draft) }}
              events={existingCellEvents}
            />
            <SheetRowMessages nif={draft.nif} error={rowError}>
              <ContractMandateAlert contract={{ ...contract, durationMonths: Number(draft.durationMonths.trim() || 12) }} minister={findContractMinister(contract, ministerRegistry)} />
            </SheetRowMessages>
          </div>
          {contract.tags && contract.tags.length > 0 && (
            <div style={{
              display: "flex", gap: "4px", flexWrap: "wrap",
              padding: `4px 8px 4px ${STATUS_COLUMN_WIDTH + ACTIONS_COLUMN_WIDTH + 10}px`,
              borderBottom: "1px solid var(--border)",
              background: "var(--bg)",
              borderRight: "1px solid var(--border)"
            }}>
              {contract.tags.map(tag => (
                <TagBadge key={tag.id} tag={tag} />
              ))}
            </div>
          )}
        </div>
      );
    });
  }

  const activeCommentContract = commentOpenContractId
    ? visibleContracts.find((contract) => contract.id === commentOpenContractId) ?? null
    : null;
  const alertsRow = newRows.find(row => row.id === alertsRowId);
  const activeCommentNewRow = newRows.find(row => row.id === newRowComment?.id);

  return (
    <div
      className="contracts-sheet-wrapper contracts-data-sheet"
      data-freeze-identity={freezeIdentity}
      ref={sheetRootRef}
      onPaste={handleSheetPaste}
      onFocusCapture={event => {
        const target = event.target as HTMLElement;
        if (target.dataset.sheetRow) editSession.current++;
        setActiveColumn(target.dataset.sheetCol === undefined ? null : Number(target.dataset.sheetCol));
      }}
      onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setActiveColumn(null);
      }}
      onKeyDownCapture={event => {
        if (editing || !(event.target as HTMLElement).dataset.sheetRow || !(event.ctrlKey || event.metaKey) || event.altKey) return;
        if (event.key.toLowerCase() === "z" || event.key.toLowerCase() === "y") {
          event.preventDefault();
          event.stopPropagation();
          restoreHistory(event.shiftKey || event.key.toLowerCase() === "y");
        }
      }}
      style={{
        "--entry-width": `${sheetViewportWidth / effectiveZoom}px`,
        "--sheet-state-width": `${STATUS_COLUMN_WIDTH}px`,
        "--sheet-actions-width": `${ACTIONS_COLUMN_WIDTH}px`,
        "--sheet-nif-left": `${STATUS_COLUMN_WIDTH + ACTIONS_COLUMN_WIDTH}px`,
        "--sheet-first-name-left": `${STATUS_COLUMN_WIDTH + ACTIONS_COLUMN_WIDTH + columnWidths.nif}px`,
        "--sheet-last-name-left": `${STATUS_COLUMN_WIDTH + ACTIONS_COLUMN_WIDTH + columnWidths.nif + columnWidths.firstName}px`
      } as React.CSSProperties}
    >
      {activeDossier && <ContractDossierBanner dossier={activeDossier} dossiers={dossiers} />}
      <div className="sheet-edit-toolbar" role="toolbar" aria-label="Actions du tableur">
        <div className="sheet-edit-actions">
          <div className="sheet-edit-history">
            <button type="button" className="icon-btn" aria-label="Annuler la saisie" title="Annuler (Ctrl/⌘ Z)" disabled={editing || !history.current.past.length || sheetBusy} onMouseDown={event => event.preventDefault()} onClick={() => restoreHistory(false)}>
              <span className="material-symbols-rounded" aria-hidden="true">undo</span>
            </button>
            <button type="button" className="icon-btn" aria-label="Rétablir la saisie" title="Rétablir (Ctrl/⌘ Maj Z)" disabled={editing || !history.current.future.length || sheetBusy} onMouseDown={event => event.preventDefault()} onClick={() => restoreHistory(true)}>
              <span className="material-symbols-rounded" aria-hidden="true">redo</span>
            </button>
          </div>
          <button type="button" className="btn btn-primary" onMouseDown={event => event.preventDefault()} onClick={() => insertNewRowAfter(newRowsRef.current[newRowsRef.current.length - 1].id)} disabled={sheetBusy}>
            <span className="material-symbols-rounded" aria-hidden="true">add</span>Ligne
          </button>
          {pastedCount > 0 && <button type="button" className="btn btn-primary" onMouseDown={event => event.preventDefault()} onClick={() => void savePastedRows()} disabled={editing || sheetBusy || Object.values(nifCheckingRows).some(Boolean)}>
            <span className="material-symbols-rounded" aria-hidden="true">check</span>Enregistrer les lignes collées ({pastedCount})
          </button>}
          {showToolbar && <button type="button" className={`btn btn-outline ${defaultsOpen ? "active" : ""}`} aria-label="Valeurs par défaut" aria-expanded={defaultsOpen} aria-controls="sheet-defaults" onMouseDown={event => event.preventDefault()} onClick={() => setDefaultsOpen(open => !open)}>
            <span className="material-symbols-rounded" aria-hidden="true">tune</span>Valeurs par défaut{activeDefaultCount > 0 && <span className="sheet-default-count" aria-label={`${activeDefaultCount} actives`}>{activeDefaultCount}</span>}
          </button>}
        </div>
        <div className="sheet-edit-controls">{controls}</div>
      </div>
      {pasteError && <div className="contracts-sheet-inline-error" role="alert">{pasteError}</div>}
      {showToolbar && defaultsOpen ? (
        <div id="sheet-defaults" className="contracts-sheet-toolbar contracts-sheet-toolbar-defaults">
          <div className="sheet-default-fields">
            <div className={`sheet-default-field ${useDefaultDossier ? "is-active" : ""}`}>
              <label className="sheet-default-toggle">
                <span className="material-symbols-rounded" aria-hidden="true">folder</span><span>Dossier</span>
                <input type="checkbox" role="switch" aria-label="Activer dossier par défaut" checked={useDefaultDossier} disabled={sheetBusy} onChange={event => toggleDefaultDossier(event.target.checked)} />
              </label>
              <select aria-label="Dossier par défaut" className="select defaults-select" disabled={!useDefaultDossier || sheetBusy} value={defaultDossierId} onChange={event => chooseDefaultDossier(event.target.value)}><DossierSelectOptions dossiers={dossiers} /></select>
            </div>
            <div className={`sheet-default-field ${useDefaultDuration ? "is-active" : ""}`}>
              <label className="sheet-default-toggle">
                <span className="material-symbols-rounded" aria-hidden="true">calendar_month</span><span>Durée</span>
                <input type="checkbox" role="switch" aria-label="Activer durée par défaut" checked={useDefaultDuration} disabled={sheetBusy} onChange={event => setUseDefaultDuration(event.target.checked)} />
              </label>
              <DefaultDurationField value={defaultDuration} disabled={!useDefaultDuration || sheetBusy} onChange={setDefaultDuration} />
            </div>
            <div className={`sheet-default-field ${useDefaultAddress ? "is-active" : ""}`}>
              <label className="sheet-default-toggle">
                <span className="material-symbols-rounded" aria-hidden="true">location_on</span><span>Adresse</span>
                <input type="checkbox" role="switch" aria-label="Activer adresse par défaut" checked={useDefaultAddress} disabled={sheetBusy} onChange={event => setUseDefaultAddress(event.target.checked)} />
              </label>
              <AutocompleteField ariaLabel="Adresse par défaut" disabled={!useDefaultAddress || sheetBusy} className="input defaults-autocomplete" value={defaultAddress} onChange={setDefaultAddress} items={addressItems} placeholder="Adresse par défaut" pinCategory="address" />
            </div>
            <div className={`sheet-default-field ${useDefaultAssignment ? "is-active" : ""}`}>
              <label className="sheet-default-toggle">
                <span className="material-symbols-rounded" aria-hidden="true">business</span><span>Affectation</span>
                <input type="checkbox" role="switch" aria-label="Activer affectation par défaut" checked={useDefaultAssignment} disabled={sheetBusy} onChange={event => setUseDefaultAssignment(event.target.checked)} />
              </label>
              <AssignmentField ariaLabel="Affectation par défaut" disabled={!useDefaultAssignment || sheetBusy} className="input defaults-autocomplete" value={defaultAssignment} onChange={setDefaultAssignment} address={defaultAddress} institutions={allInstitutions} placeholder="Affectation par défaut" pinCategory="assignment" />
            </div>
            <div className={`sheet-default-field ${useDefaultComment ? "is-active" : ""}`}>
              <label className="sheet-default-toggle">
                <span className="material-symbols-rounded" aria-hidden="true">chat_bubble</span><span>Commentaire</span>
                <input type="checkbox" role="switch" aria-label="Activer commentaire par défaut" checked={useDefaultComment} disabled={sheetBusy} onChange={event => setUseDefaultComment(event.target.checked)} />
              </label>
              <input aria-label="Commentaire par défaut" disabled={!useDefaultComment || sheetBusy} className="input defaults-input" value={defaultComment} onChange={event => setDefaultComment(event.target.value)} placeholder="Commentaire par défaut" />
            </div>
          </div>
          <div className="sheet-default-actions">
            <button type="button" className="btn btn-ghost" disabled={!activeDefaultCount || sheetBusy} onClick={disableDefaults}>Tout désactiver</button>
            <button type="button" className="btn btn-outline" disabled={sheetBusy || !missingDefaultsChanges().length} onClick={completeDraftDefaults}>Compléter les champs vides</button>
          </div>
        </div>
      ) : null}
      <div className="contracts-sheet-scroll" ref={sheetScrollRef}>
        <div
          className="contracts-sheet-grid"
          style={{
            width: `${sheetGridWidth}px`,
            zoom: effectiveZoom,
            // Let memoized rows follow the header without re-rendering their inputs on focus.
            ...(activeColumn === null ? {} : { [`--sheet-column-${activeColumn}`]: "var(--sheet-column-tint)" })
          } as React.CSSProperties}
        >
          <div className="contracts-sheet-header-shell">
            <div className="contracts-sheet-state-head" title="Synchronisation">
              <span className="material-symbols-rounded">sync</span>
            </div>
            <div className="contracts-sheet-menu-head" aria-hidden="true" />
            <div className="contracts-sheet-header" style={{ gridTemplateColumns }}>
              {visibleColumns.map((column, index) => (
                <div key={column.key} data-field={column.key} className={`contracts-sheet-head-cell${activeColumn === index ? " is-active-column" : ""}`}>
                  <span>{column.label}</span>
                  <button
                    type="button"
                    className="contracts-sheet-resizer"
                    aria-label={`Redimensionner ${column.label}`}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      setResizing({
                        key: column.key,
                        startX: event.clientX,
                        startWidth: columnWidths[column.key],
                        startZoom: effectiveZoom
                      });
                    }}
                  />
                </div>
              ))}
            </div>
          </div>

          {newRows.map(source => {
            const rowKey = getNewRowKey(source.id);
            const nifStatus = nifStatusByRow[source.id];
            const edit = inlineEdit?.rowId === source.id ? inlineEdit : null;
            const duplicate = edit?.contract ?? (nifStatus?.type === "blocked" ? nifStatus.contract : undefined);
            const isBlocked = !!edit || nifStatus?.type === "blocked";
            const saved = duplicate && toDraft(duplicate);
            const row = { ...source, draft: edit
              ? { ...edit.draft, phone: edit.draft.phone ?? saved?.phone }
              : saved ? { ...saved, nif: source.draft.nif } : source.draft };
            const errors = edit?.errors ?? (duplicate ? {} : fieldErrors(rowKey, row.draft));
            const rowError = newRowErrors[row.id];
            const creating = Boolean(creatingRows[row.id]);
            const hasValues = !isDraftEmpty(normalizeDraft(row.draft));
            const nifChecking = Boolean(nifCheckingRows[row.id]);

            let syncState: SyncState = "empty";
            let label = "Vide";

            if (creating) {
               syncState = "saving";
               label = "Enregistrement en cours...";
            } else if (rowError || Object.keys(errors).length) {
               syncState = "error";
               label = rowError || Object.values(errors)[0] || "Erreur de saisie";
            } else if (duplicate && !edit) {
               syncState = "saved";
               label = "Contrat existant";
            } else if (hasValues) {
               syncState = "unsaved";
               label = "Non synchronisé";
            }

            return (
              <div key={row.id} className={`contracts-sheet-row-wrap${duplicate ? " is-existing-entry" : ""}${edit ? " is-entry-editing" : ""}`}>
                {duplicate && <ExistingContractActions
                  contract={duplicate}
                  editing={!!edit}
                  busy={creating || nifChecking || (editing && !edit)}
                  onEdit={canEdit ? () => {
                    setNewRowErrors(previous => ({ ...previous, [row.id]: "" }));
                    setInlineEdit({ rowId: row.id, contract: duplicate, draft: row.draft, initialPhone: row.draft.phone });
                  } : undefined}
                  onCancel={() => {
                    setInlineEdit(null);
                    setNewRowErrors(previous => ({ ...previous, [row.id]: "" }));
                    window.requestAnimationFrame(() => focusNewRowCell(row.id, 0));
                  }}
                  onSave={() => void saveInlineEdit()}
                />}
                <div className={`contracts-sheet-row-shell ${creating ? "is-saving" : ""}`}>
                  {renderRowStatusIcon(rowKey, syncState, label, {
                    hasComment: Boolean(row.draft.comment.trim()),
                    alertsCount: contractAlertCount(row.draft),
                    onAlertsClick: !isBlocked && !creating ? () => setAlertsRowId(row.id) : undefined,
                    onCommentClick: isBlocked ? undefined : () => setNewRowComment({ id: row.id, value: newRowComments(row.draft.comment) }),
                    onAddClick: !hasValues && !creating ? () => insertNewRowAfter(row.id) : undefined,
                    addLabel: "Ajouter une ligne en dessous",
                    onSaveClick: hasValues && !creating && !nifChecking && !isBlocked
                      ? () => { void maybeCreateFromNewRow(row.id); }
                      : undefined,
                    saveLabel: "Valider et enregistrer cette ligne",
                    onDeleteClick: hasValues && !creating && !duplicate ? () => clearNewRow(row.id) : undefined,
                    deleteLabel: "Effacer cette ligne"
                  })}
                  <SpreadsheetRow
                    rowKey={rowKey}
                    columns={visibleColumns}
                    errors={errors}
                    locked={isBlocked && !edit}
                    busy={creating}
                    className={`contracts-sheet-row contracts-sheet-row-new ${creating ? "is-saving" : ""}`}
                    style={{ gridTemplateColumns }}
                  >
                    {/* NIF cell with inline status indicator */}
                    <div className="contracts-sheet-nif-field">
                      <input
                        data-sheet-row={rowKey}
                        data-sheet-col={0}
                        className="input contracts-sheet-input"
                        style={{ "--sheet-input-trailing-space": (nifChecking || nifStatus?.type === "renewal") ? "32px" : "10px" } as React.CSSProperties}
                        value={row.draft.nif}
                        placeholder="000-000-000-0"
                        onBeforeInput={(event) => prepareNifDigitOverwrite(event.currentTarget, (event.nativeEvent as InputEvent).data)}
                        onChange={(event) => {
                          const wasComplete = row.draft.nif.replace(/\D/g, "").length === 10;
                          const formatted = formatNifInputElement(event.currentTarget);
                          setNewField(row.id, "nif", formatted);
                          if (edit) return;
                          if (!wasComplete) checkAutoNext(row.id, 0, "nif", formatted);
                          const digits = formatted.replace(/\D/g, "");
                          if (digits.length === 10) {
                            void handleNewRowNifComplete(row.id, formatted);
                          }
                        }}
                        onKeyDown={(event) => handleGridArrowNavigation(event, rowKey, 0)}
                      />
                      <div className="contracts-sheet-nif-indicator" style={{ pointerEvents: "none" }}>
                        {/* Loading spinner */}
                        {nifChecking && (
                          <span
                            className="material-symbols-rounded is-spinning"
                            style={{ fontSize: "15px", color: "var(--ink-muted)" }}
                          >sync</span>
                        )}
                        {/* Renewal badge */}
                        {!nifChecking && nifStatus?.type === "renewal" && (
                          <span
                            className="material-symbols-rounded"
                            title={nifStatus.message}
                            style={{ fontSize: "16px", color: "#ca8a04", cursor: "default" }}
                          >autorenew</span>
                        )}
                      </div>
                    </div>
                    <textarea
                      rows={1}
                      data-sheet-row={rowKey}
                      data-sheet-col={1}
                      className="input contracts-sheet-input contracts-sheet-input-multiline"
                      value={row.draft.firstName}
                      placeholder="Prénom"
                      onChange={(event) => setNewField(row.id, "firstName", event.target.value)}
                      onKeyDown={(event) => handleGridArrowNavigation(event, rowKey, 1)}
                    />
                    <textarea
                      rows={1}
                      data-sheet-row={rowKey}
                      data-sheet-col={2}
                      className="input contracts-sheet-input contracts-sheet-input-multiline"
                      value={row.draft.lastName}
                      placeholder="Nom"
                      onChange={(event) => setNewField(row.id, "lastName", event.target.value)}
                      onKeyDown={(event) => handleGridArrowNavigation(event, rowKey, 2)}
                    />
                    <input
                      data-sheet-row={rowKey}
                      data-sheet-col={3}
                      className="input contracts-sheet-input"
                      value={row.draft.gender}
                      placeholder="H / F"
                      onChange={(event) => {
                        const val = event.target.value.toUpperCase();
                        let nextGender = val;
                        if (val === "H" || val === "HOMME") nextGender = "Homme";
                        else if (val === "F" || val === "FEMME") nextGender = "Femme";

                        setNewField(row.id, "gender", nextGender as any);
                        checkAutoNext(row.id, 3, "gender", nextGender);
                      }}
                      onKeyDown={(event) => {
                        handleGenderShortcut(event, (value) => {
                          setNewField(row.id, "gender", value);
                          checkAutoNext(row.id, 3, "gender", value);
                        });
                        handleGridArrowNavigation(event, rowKey, 3);
                      }}
                    />
                    <input
                      data-sheet-row={rowKey}
                      data-sheet-col={4}
                      className="input contracts-sheet-input"
                      value={row.draft.ninu}
                      placeholder="0000000000"
                      onChange={(event) => {
                        setNewField(row.id, "ninu", event.target.value);
                        checkAutoNext(row.id, 4, "ninu", event.target.value);
                      }}
                      onKeyDown={(event) => handleGridArrowNavigation(event, rowKey, 4)}
                    />
                    <AutocompleteField
                      multiline
                      dataSheetRow={rowKey}
                      dataSheetCol={5}
                      className="input contracts-sheet-input contracts-sheet-input-multiline"
                      value={row.draft.address}
                      onChange={(value) => setNewField(row.id, "address", value)}
                      onKeyDown={(event) => handleGridArrowNavigation(event, rowKey, 5)}
                      items={addressItems}
                      placeholder="Adresse"
                      featuredItem={featuredAddress}
                      pinCategory="address"
                    />
                    <AutocompleteField
                      multiline
                      dataSheetRow={rowKey}
                      dataSheetCol={6}
                      className="input contracts-sheet-input contracts-sheet-input-multiline"
                      value={row.draft.position}
                      onChange={(value) => setNewField(row.id, "position", value)}
                      onSelect={(item) => applyNewPositionSelection(row.id, item)}
                      onKeyDown={(event) => handleGridArrowNavigation(event, rowKey, 6)}
                      items={row.draft.gender === "Femme" ? femininePositionItems : positionItems}
                      placeholder="Poste"
                      featuredItem={featuredPosition}
                      pinCategory="position"
                    />
                    <AssignmentField
                      multiline
                      dataSheetRow={rowKey}
                      dataSheetCol={7}
                      className="input contracts-sheet-input contracts-sheet-input-multiline"
                      value={row.draft.assignment}
                      onChange={(value) => setNewField(row.id, "assignment", value)}
                      onKeyDown={(event) => handleGridArrowNavigation(event, rowKey, 7)}
                      address={row.draft.address} institutions={allInstitutions}
                      placeholder="Affectation"
                      featuredItem={featuredAssignment}
                      pinCategory="assignment"
                    />
                    <SalaryField
                      dataSheetRow={rowKey}
                      dataSheetCol={8}
                      className="input contracts-sheet-input"
                      value={row.draft.salaryNumber}
                      grid={salaryGrid} position={row.draft.position} checkSalary={salaryGridData !== undefined}
                      placeholder="Ex: 45000"
                      onChange={(value) => setNewField(row.id, "salaryNumber", value)}
                      onKeyDown={(event) => handleGridArrowNavigation(event, rowKey, 8)}
                    />
                    <input
                      data-sheet-row={rowKey}
                      data-sheet-col={9}
                      className="input contracts-sheet-input"
                      value={row.draft.durationMonths}
                      placeholder="12"
                      inputMode="numeric"
                      onChange={(event) => setNewField(row.id, "durationMonths", event.target.value)}
                      onKeyDown={(event) => handleGridArrowNavigation(event, rowKey, 9)}
                      onBlur={(event) => {
                        if (phoneVisible || pastedRowsRef.current.has(rowKey)) return;
                        void maybeCreateFromNewRow(row.id, {
                          durationMonths: event.currentTarget.value
                        }, !event.relatedTarget);
                      }}
                    />
                    {phoneVisible && <input
                      type="tel"
                      data-sheet-row={rowKey}
                      data-sheet-col={10}
                      className="input contracts-sheet-input"
                      value={row.draft.phone ?? ""}
                      onChange={event => setNewField(row.id, "phone", event.target.value)}
                      onKeyDown={event => handleGridArrowNavigation(event, rowKey, 10)}
                      onBlur={event => {
                        if (!pastedRowsRef.current.has(rowKey)) void maybeCreateFromNewRow(row.id, {}, !event.relatedTarget);
                      }}
                    />}
                  </SpreadsheetRow>
                  <SheetRowMessages nif={row.draft.nif} error={rowError}>
                    {!isBlocked && <NifPrefixWarning nif={row.draft.nif} ninu={row.draft.ninu} disabled={sheetBusy}
                      onSwap={swap => {
                        const after = { ...row.draft, ...swap };
                        applyChanges(recordChanges([{ rowKey, before: row.draft, after }], rowKey, 0));
                        void handleNewRowNifComplete(row.id, swap.nif, false);
                      }} />}
                    {hasValues && <ContractMandateAlert contract={{ workspaceId, durationMonths: Number(row.draft.durationMonths.trim() || 12), annee_fiscale: getStoredFiscalYear() }} minister={currentMinister} />}
                    {nifStatus?.type === "renewal" && (
                      <div className="sheet-renewal">
                        <span className="material-symbols-rounded" aria-hidden="true">autorenew</span>
                        {nifStatus.message}
                      </div>
                    )}
                  </SheetRowMessages>
                </div>
              </div>
            );
          })}

          {renderExistingRows(correctionContracts)}

          <button type="button" className="contracts-sheet-divider sheet-recent-toggle" aria-expanded={recentOpen} aria-controls="sheet-recent-contracts" onClick={() => setRecentOpen(open => !open)}>
            <span className="material-symbols-rounded" aria-hidden="true">{recentOpen ? "expand_more" : "chevron_right"}</span>
            <span className="material-symbols-rounded" aria-hidden="true">history</span>
            <strong>Contrats récents</strong><span>{recentContracts.length + pendingCreations.length}</span>
          </button>
          <div id="sheet-recent-contracts" hidden={!recentOpen}>
          {pendingCreations.map(job => (
            <div key={job.contractId} className="contracts-sheet-row-wrap" aria-busy="true">
              <div className="contracts-sheet-row-shell is-saving">
                {renderRowStatusIcon(getExistingRowKey(job.contractId), "saving", "Enregistrement en cours...", {})}
                <PendingContractCells job={job} columns={visibleColumns} gridTemplateColumns={gridTemplateColumns} />
              </div>
            </div>
          ))}
          {renderExistingRows(recentContracts)}

          </div>
        </div>
      </div>
      {alertsContract && <SavedContractAlertsDialog contract={alertsContract} readOnly={!canEdit} onClose={() => setAlertsContract(null)} />}
      {alertsRow && <ContractAlertsDialog initial={alertsRow.draft.documentAlerts} initialIdentifiers={alertsRow.draft.identifierAlerts}
        name={`${alertsRow.draft.firstName} ${alertsRow.draft.lastName}`.trim()}
        onClose={() => setAlertsRowId(null)} onSave={(documentAlerts, identifierAlerts) => {
          const row = newRowsRef.current.find(item => item.id === alertsRow.id);
          if (!row || creatingRowIdsRef.current.has(row.id)) throw new Error("La ligne est en cours d’enregistrement.");
          const rowKey = getNewRowKey(row.id);
          const draft = { ...row.draft, documentAlerts, identifierAlerts };
          recordChanges([{ rowKey, before: row.draft, after: draft }], rowKey, 0);
          const rows = newRowsRef.current.map(item => item.id === row.id ? { ...item, draft } : item);
          newRowsRef.current = rows;
          setNewRows(rows);
        }} />}
      {activeCommentContract && <ContractCommentModal
        key={activeCommentContract.id}
        contractLabel={`${activeCommentContract.firstName} ${activeCommentContract.lastName}`}
        value={activeCommentContract.commentaire}
        history={activeCommentContract.auditHistory}
        isSaving={updateContractComment.isPending}
        onClose={() => setCommentOpenContractId(null)}
        onSave={value => saveComment(activeCommentContract, value)}
      />}
      {activeCommentNewRow && <ContractCommentModal
        key={activeCommentNewRow.id}
        contractLabel={`${activeCommentNewRow.draft.firstName} ${activeCommentNewRow.draft.lastName}`}
        value={newRowComment?.value}
        onClose={() => setNewRowComment(null)}
        onSave={value => setNewField(activeCommentNewRow.id, "comment", value ?? "")}
      />}
      {/* ── Modal MSPP ──────────────────────────────────── */}
      {msppModalOpen && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setMsppModalOpen(false); }}
          style={{
            position: "fixed", inset: 0, zIndex: 3000,
            background: "rgba(0,0,0,0.5)",
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: "16px"
          }}
        >
          <div style={{
            background: "var(--panel, #fff)",
            borderRadius: "12px",
            width: "100%",
            maxWidth: "520px",
            maxHeight: "80vh",
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            boxShadow: "0 20px 60px rgba(0,0,0,0.3)"
          }}>
            <div style={{
              display: "flex", alignItems: "center", justifyContent: "space-between",
              padding: "12px 16px",
              borderBottom: "1px solid var(--border, #eee)"
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span className="material-symbols-rounded" style={{ fontSize: "20px", color: "var(--accent, #10b981)" }}>verified_user</span>
                <span style={{ fontWeight: 600, fontSize: "14px" }}>Vérification MSPP</span>
              </div>
              <button
                type="button"
                onClick={() => setMsppModalOpen(false)}
                style={{ background: "none", border: "none", cursor: "pointer", padding: "4px", lineHeight: 1 }}
              >
                <span className="material-symbols-rounded" style={{ fontSize: "20px", color: "var(--ink-muted, #666)" }}>close</span>
              </button>
            </div>
            <div style={{ flex: 1, position: "relative", minHeight: "320px", display: "flex", flexDirection: "column" }}>
              {msppLoading && (
                <div style={{
                  position: "absolute", inset: 0, zIndex: 10,
                  background: "var(--panel, #fff)",
                  display: "flex", alignItems: "center", justifyContent: "center", gap: "12px"
                }}>
                  <span className="material-symbols-rounded is-spinning" style={{ color: "var(--accent, #10b981)" }}>sync</span>
                  <span style={{ fontSize: "13px", color: "var(--ink-muted, #666)" }}>Chargement du MSPP...</span>
                </div>
              )}
              <iframe
                srcDoc={msppHtml}
                title="Vérification du permis MSPP"
                style={{ flex: 1, border: "none" }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
