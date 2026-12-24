import { ChevronDown, Folder, Layers, Paperclip, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import { CommentList } from "../../app/ui/CommentEditor";
import type { Contract } from "../../data/types";
import { readComments } from "../../lib/comments";
import { getContractFiscalYear } from "../../lib/contractDateFilters";
import { contractAlertCount, describeDocumentAlerts, describeIdentifierAlerts } from "../../lib/contractDocumentAlerts";
import { formatCurrency } from "../../lib/format";
import { findContractMinister, type MinisterRegistry } from "../../lib/ministers";
import { PersonAttachmentsDialog } from "../attachments/PersonAttachmentsDialog";
import { useAuth } from "../auth/auth";
import { salaryOutsideGrid, type SalaryGridEntry } from "../salary-grid/salaryGrid";
import { statusBadges } from "./ContractCardSummary";
import { CardLabel } from "../spelling/CardLabel";
import type { CardSpelling } from "../spelling/localSpelling";
import { contractMandateWarning } from "./ContractMandateAlert";
import { normalizeNif } from "./contractImport";
import { TagBadge } from "./TagBadge";

type Props = {
  contract: Contract;
  spelling: CardSpelling;
  roadmap?: React.ReactNode;
  list?: {
    grid?: SalaryGridEntry[];
    ministers?: MinisterRegistry;
    restrictions: ReadonlyMap<string, string[]>;
    creator?: string;
    year: string;
    dossier?: string;
    lot?: string;
    onDossier: () => void;
    onLot: () => void;
    onTag: (id: string) => void;
  };
};

export function MobileContract({ contract, spelling, list, roadmap }: Props) {
  const { can, isLocked } = useAuth();
  const [expanded, setExpanded] = useState(false);
  const [attachments, setAttachments] = useState(false);
  const detailId = useId();
  const step = statusBadges[contract.status];
  const year = getContractFiscalYear(contract);
  const alerts = contractAlertCount(contract);
  const nif = contract.nif?.trim() || contract.applicantId?.trim() || "";
  const restriction = list?.restrictions.get(normalizeNif(nif) ?? "")?.join(" · ");
  const mandate = list && contractMandateWarning(contract, findContractMinister(contract, list.ministers));
  const outsideGrid = list?.grid && salaryOutsideGrid(list.grid, contract.position, contract.salaryNumber);
  const name = (contract.firstName + " " + contract.lastName).trim();

  return <div className={list ? "contracts-row mobile-contract" : "mobile-contract"}>
    <button type="button" className="mobile-contract-toggle" aria-expanded={expanded}
      aria-controls={expanded ? detailId : undefined} onClick={() => setExpanded(!expanded)}>
      <span className="mobile-contract-title">
        <strong className="contracts-name">{name}</strong>
        <span className={`badge contract-step ${step?.className ?? ""}`}>{step?.label ?? contract.status}</span>
      </span>
      <span className="mobile-contract-post"><CardLabel value={contract.position} correction={spelling("position", contract.position)} /></span>
      <span className="mobile-contract-numbers">
        <span>{nif ? "NIF " + nif : contract.ninu ? "NINU " + contract.ninu : ""}</span>
        <b className={outsideGrid ? "outside-grid" : undefined}><span data-contract-field="salaryNumber">{formatCurrency(contract.salaryNumber)}</span> HTG</b>
      </span>
      {(alerts > 0 || restriction || mandate || (list && year !== list.year)) && <span className="mobile-contract-flags">
        {list && year !== list.year && <span>{year}</span>}
        {alerts > 0 && <span><TriangleAlert size={14} aria-hidden />{alerts} alerte{alerts > 1 && "s"}</span>}
        {restriction && <span>{restriction}</span>}
        {mandate && <span>Hors mandat</span>}
      </span>}
      <ChevronDown className="mobile-contract-chevron" size={17} aria-hidden />
    </button>
    {roadmap && <div className="mobile-roadmap-control">{roadmap}</div>}
    {expanded && <div className="mobile-contract-detail" id={detailId}>
      <dl>
        {contract.assignment && <><dt>Affectation</dt><dd><CardLabel value={contract.assignment}
          correction={spelling("assignment", contract.assignment)} /></dd></>}
        <dt>Durée</dt><dd>{contract.durationMonths} mois · {year}</dd>
        {nif && contract.ninu && <><dt>NINU</dt><dd>{contract.ninu}</dd></>}
        {contract.gender && <><dt>Sexe</dt><dd>{contract.gender}</dd></>}
        {contract.address && <><dt>Adresse</dt><dd>{contract.address}</dd></>}
        <dt>Saisie</dt><dd>{new Date(contract.createdAt).toLocaleDateString("fr-FR")}{list?.creator && " · " + list.creator}</dd>
      </dl>
      {alerts > 0 && <div className="mobile-contract-warning">{[
        describeDocumentAlerts(contract.documentAlerts), describeIdentifierAlerts(contract.identifierAlerts)
      ].filter(Boolean).join("\n")}</div>}
      {mandate && <div className="mobile-contract-warning">{mandate}</div>}
      {can("contracts.edit") && <CommentList entries={readComments(contract.commentaire, contract.auditHistory)} />}
      <div className="mobile-contract-links">
        {list?.dossier && <button type="button" aria-label={`Filtrer par dossier ${list.dossier}`} onClick={list.onDossier}><Folder size={16} aria-hidden />{list.dossier}</button>}
        {list?.lot && <button type="button" aria-label={`Filtrer par lot ${list.lot}`} onClick={list.onLot}><Layers size={16} aria-hidden />{list.lot}</button>}
        {contract.tags?.map(tag => <TagBadge key={tag.id} tag={tag} onFilter={list?.onTag} />)}
        <button type="button" onClick={() => setAttachments(true)}><Paperclip size={16} aria-hidden />Pièces jointes</button>
      </div>
    </div>}
    {attachments && !isLocked &&
      <PersonAttachmentsDialog readOnly person={contract} onClose={() => setAttachments(false)} />}
  </div>;
}
