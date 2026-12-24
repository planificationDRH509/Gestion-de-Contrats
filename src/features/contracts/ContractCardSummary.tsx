import { memo, useEffect, useMemo, useState } from "react";
import { BriefcaseBusiness, ChevronDown, CircleDollarSign, Clock3, MapPin, TriangleAlert, UserRound } from "lucide-react";
import type { Contract, ContractStatus, Tag } from "../../data/types";
import { getContractFiscalYear } from "../../lib/contractDateFilters";
import { contractAlertCount, describeDocumentAlerts, describeIdentifierAlerts } from "../../lib/contractDocumentAlerts";
import { CONTRACT_DRAFT_IDS_2026 } from "../../lib/contractDrafts2026";
import { LEGACY_DRAFT } from "../../lib/drafts";
import { formatCurrency } from "../../lib/format";
import { findContractMinister, type MinisterRegistry } from "../../lib/ministers";
import { salaryOutsideGrid, type SalaryGridEntry } from "../salary-grid/salaryGrid";
import type { useContractCardEdit } from "./ContractCardEdit";
import { CardLabel } from "../spelling/CardLabel";
import type { CardSpelling } from "../spelling/localSpelling";
import { resolveContractDraft } from "./contractDraftSelection";
import { normalizeNif } from "./contractImport";
import { contractMandateWarning } from "./ContractMandateAlert";
import { TagBadge } from "./TagBadge";

export const statusBadges: Record<ContractStatus, { label: string; className: string }> = {
  draft: { label: "Brouillon", className: "badge-saisie" },
  final: { label: "Final", className: "badge-final" },
  saisie: { label: "Saisie", className: "badge-saisie" },
  liste: { label: "En lot", className: "badge-final" },
  correction: { label: "Correction", className: "badge-correction" },
  imprime: { label: "Imprimé", className: "badge-imprime" },
  signe: { label: "Signé", className: "badge-signe" },
  transfere: { label: "Transféré", className: "badge-transfere" },
  classe: { label: "Classé", className: "badge-classe" }
};

export function getContractStatusLabel(status: ContractStatus) {
  return statusBadges[status]?.label ?? status;
}

// « En lot » est géré uniquement par l’attribution à un lot.
export const STATUS_MENU_OPTIONS: { id: ContractStatus; label: string }[] = [
  { id: "saisie", label: "Saisie" },
  { id: "correction", label: "Correction" },
  { id: "imprime", label: "Imprimé" },
  { id: "signe", label: "Signé" },
  { id: "transfere", label: "Transféré" },
  { id: "classe", label: "Classé" }
];

const contractDraftBadges: Record<string, { label: string; tone: string }> = {
  [CONTRACT_DRAFT_IDS_2026.support]: { label: "PS", tone: "support" },
  [CONTRACT_DRAFT_IDS_2026.other]: { label: "AC", tone: "other" },
  [CONTRACT_DRAFT_IDS_2026.cabinet]: { label: "MC", tone: "cabinet" },
  [LEGACY_DRAFT.id]: { label: "Ancien", tone: "legacy" }
};

const ContractSalary = memo(function ContractSalary({ contract, grid, input }: {
  contract: Contract;
  grid?: SalaryGridEntry[];
  input?: React.ReactNode;
}) {
  const { position, salaryNumber } = contract;
  const outsideGrid = grid !== undefined && salaryOutsideGrid(grid, position, salaryNumber);
  const draft = resolveContractDraft(contract, undefined, grid);
  const badge = draft && contractDraftBadges[draft.id];
  return (
    <span className="contract-card-pay">
      <CircleDollarSign size={16} role="img" aria-label="Salaire" />
      <span className="contract-pay-label">Salaire</span>
      <span className="contract-card-pay-amount">
        <strong data-contract-field="salaryNumber" style={outsideGrid ? { color: "#dc2626" } : undefined}>{input ?? formatCurrency(salaryNumber)}</strong>
        {draft && badge && (
          <span className={`contract-draft-badge is-${badge.tone}`} aria-label={draft.name}>
            {badge.label}
          </span>
        )}
      </span>
    </span>
  );
});

export function useContractStepInFooter() {
  const finePointer = useMemo(() => window.matchMedia?.("(pointer: fine)"), []);
  const [stepInFooter, setStepInFooter] = useState(finePointer?.matches);
  useEffect(() => {
    const update = () => setStepInFooter(finePointer?.matches);
    finePointer?.addEventListener("change", update);
    return () => finePointer?.removeEventListener("change", update);
  }, [finePointer]);
  return Boolean(stepInFooter);
}

type ContractCardSummaryProps = {
  spelling: CardSpelling;
  stepInFooter: boolean;
  children?: React.ReactNode;
  contract: Contract;
  grid?: SalaryGridEntry[];
  ministerRegistry?: MinisterRegistry;
  restrictions: ReadonlyMap<string, string[]>;
  list?: {
    currentFiscalYear: string;
    edit: ReturnType<typeof useContractCardEdit> | null;
    canEdit: boolean;
    onEditField: React.MouseEventHandler;
    statusDisabled: boolean;
    onStatusClick: React.MouseEventHandler<HTMLButtonElement>;
    selection: React.ReactNode;
    badges: (step: React.ReactNode) => React.ReactNode;
    actions: React.ReactNode;
    tagsDisabled: boolean;
    onFilterTag: (id: string) => void;
    onRemoveTag?: (tag: Tag) => void;
  };
};

export function ContractCardSummary({ contract, spelling, grid, ministerRegistry, restrictions, stepInFooter, list, children }: ContractCardSummaryProps) {
  const edit = list?.edit;
  const editable = list?.canEdit && stepInFooter;
  const firstName = edit?.input("firstName");
  const lastName = edit?.input("lastName");
  const names = !list ? `${contract.firstName} ${contract.lastName}` : <>
    <span data-contract-field="firstName">{firstName ?? (contract.firstName || "—")}</span>{" "}
    <span data-contract-field="lastName">{lastName ?? (contract.lastName || "—")}</span>
  </>;
  const onRemoveTag = list?.onRemoveTag;
  const hasPostIts = Boolean(contract.tags?.length);
  const step = statusBadges[contract.status];
  const stepClass = `badge contract-step ${step?.className ?? ""}`;
  const stepLabel = getContractStatusLabel(contract.status);
  const alertCount = contractAlertCount(contract);
  const contractFiscalYear = getContractFiscalYear(contract);
  const mandateWarning = contractMandateWarning(contract, findContractMinister(contract, ministerRegistry));
  const nif = contract.nif?.trim() || contract.applicantId?.trim() || "";
  const restriction = restrictions.get(normalizeNif(nif) ?? "")?.join(" · ");

  const Block = list ? "div" : "span";
  const status = list ? (
    <button type="button" className={stepClass} disabled={list.statusDisabled} onClick={list.onStatusClick}>
      {stepLabel}
      <ChevronDown size={13} aria-hidden="true" />
    </button>
  ) : <span className={stepClass}>{stepLabel}</span>;

  return (
    <>
      <Block className="contracts-main" onDoubleClick={list?.onEditField}
        onClick={edit || editable ? list?.onEditField : undefined} onKeyDown={edit?.keyDown}
      >
        {list?.selection}
        <span className="contracts-top">
          <UserRound size={16} aria-hidden="true" />
          <span className="contracts-name" data-original={firstName || lastName
            ? `${contract.firstName || "—"} ${contract.lastName || "—"}` : undefined}>
            {firstName || lastName ? <span className="contract-name-edit">{names}</span> : names}
          </span>
          {(editable || contract.nif || contract.ninu || contract.gender) && (
            <span className="contracts-ids">
              {(editable || contract.nif || contract.ninu) && (
                <span className="contract-numbers">
                  {(editable || contract.nif) && <span>NIF <strong data-contract-field="nif">{edit?.input("nif") ?? (contract.nif || "—")}</strong></span>}
                  {(editable || contract.ninu) && <span>NINU <strong data-contract-field="ninu">{edit?.input("ninu") ?? (contract.ninu || "—")}</strong></span>}
                </span>
              )}
              {(editable || contract.gender) && (
                <span className="contract-gender" data-contract-field="gender">
                  {edit?.input("gender") ?? (contract.gender || "—")}
                </span>
              )}
            </span>
          )}
        </span>
        {!stepInFooter && status}

        <span className="contract-position-line">
          <span className="contracts-top-meta">
            <span>
              <BriefcaseBusiness size={14} aria-hidden="true" />
              <span data-contract-field="position">{edit?.input("position") ??
                <CardLabel value={contract.position || "—"} correction={spelling("position", contract.position)} editable={editable} />}</span>
            </span>
            <span>
              <MapPin size={14} aria-hidden="true" />
              <span data-contract-field="assignment">{edit?.input("assignment") ??
                <CardLabel value={contract.assignment || "—"} correction={spelling("assignment", contract.assignment)} editable={editable} />}</span>
            </span>
          </span>
          <span className="contract-terms">
            <span className="contract-duration">
              <Clock3 size={15} aria-hidden="true" />
              <strong data-contract-field="durationMonths">{edit?.input("durationMonths") ?? contract.durationMonths} mois</strong>
            </span>
            {(editable || contract.nif || contract.ninu || contract.salaryNumber) ? (
              <ContractSalary contract={edit?.preview ?? contract} grid={grid} input={edit?.input("salaryNumber")} />
            ) : null}
          </span>
        </span>
        <span className="contract-labels">
          {alertCount > 0 && (
            <span className="contract-alert-count no-print" aria-description={[describeDocumentAlerts(contract.documentAlerts), describeIdentifierAlerts(contract.identifierAlerts)].filter(Boolean).join("\n")}>
              <TriangleAlert size={14} aria-hidden="true" />
              {alertCount} alerte{alertCount > 1 ? "s" : ""}
            </span>
          )}
          <span className="contract-tags">
            {restriction && <span className="badge contract-mandate-badge" role="status">{restriction}</span>}
            {mandateWarning && <span className="badge contract-mandate-badge" role="status" aria-label={mandateWarning}>Hors mandat</span>}
            {contractFiscalYear !== list?.currentFiscalYear ? (
              <span className="contract-list-fiscal-year" aria-label={`Année fiscale ${contractFiscalYear}`}>
                {contractFiscalYear}
              </span>
            ) : null}
          </span>
        </span>
        {children}
        {edit?.actions}
      </Block>
      {(list || stepInFooter || hasPostIts) && (
        <Block className="contracts-actions" onClick={list ? event => event.stopPropagation() : undefined}>
          {(list || stepInFooter) && <Block className="contracts-badges">
            {list ? list.badges(stepInFooter ? status : null) : status}
          </Block>}
          {hasPostIts && (
            <span className="contract-post-its">
              {contract.tags?.map(tag => (
                <TagBadge key={tag.id} tag={tag} showTooltip={false}
                  onFilter={list?.onFilterTag} disabled={list?.tagsDisabled}
                  onRemove={onRemoveTag ? () => onRemoveTag(tag) : undefined} />
              ))}
            </span>
          )}
          {list?.actions}
        </Block>
      )}
    </>
  );
}
