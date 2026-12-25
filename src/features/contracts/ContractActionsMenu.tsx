import {
  ChevronsDownUp, ChevronsUpDown, Eye, FileText, FolderInput, ListPlus, Phone,
  Trash2, TriangleAlert, X, type LucideIcon
} from "lucide-react";
import type { AppPermission } from "../auth/permissions";
import "./contractCardMenu.css";

type Props = {
  label: string;
  selectionCount: number;
  can: (permission: AppPermission) => boolean;
  expanded: boolean;
  onClose: () => void;
  onView: () => void;
  onDetails: () => void;
  onChangeLot?: () => void;
  onChangeDossier?: () => void;
  alertsLabel: string;
  onAlerts?: () => void;
  onPhone?: () => void;
  onLetter?: () => void;
  deleteDisabled?: boolean;
  onDelete: () => void;
};

function Action({ icon: Icon, label, onClick, danger = false, disabled = false }: {
  icon: LucideIcon; label: string; onClick: () => void; danger?: boolean; disabled?: boolean;
}) {
  return <button type="button" role="menuitem" className={`context-menu-item contract-action${danger ? " is-danger" : ""}`} onClick={onClick} disabled={disabled}>
    <Icon size={17} strokeWidth={1.75} aria-hidden="true" />
    <span>{label}</span>
  </button>;
}

// Both entry points use this list. The card and selection bars own their direct actions.
export function ContractActionsMenu(props: Props) {
  const { can, selectionCount, expanded } = props;
  const single = selectionCount <= 1;
  const onPhone = can("contracts.edit") && props.onPhone;
  const onChangeDossier = !selectionCount && can("dossiers.manage") && props.onChangeDossier;
  const onChangeLot = !selectionCount && can("contracts.edit") && props.onChangeLot;
  return <>
    <div className="contract-menu-heading">
      <strong>{props.label}</strong>
      <button type="button" className="icon-btn" onClick={props.onClose} aria-label="Fermer le menu"><X size={16} aria-hidden="true" /></button>
    </div>
    <div className="contract-menu-group">
      <Action icon={Eye} label="Voir le contrat" onClick={props.onView} />
      {single && <Action icon={expanded ? ChevronsDownUp : ChevronsUpDown}
        label={expanded ? "Masquer les informations" : "Afficher les informations"} onClick={props.onDetails} />}
      {single && props.onLetter && <Action icon={FileText} label="Lettre d’affectation" onClick={props.onLetter} />}
    </div>
    {single && (props.onAlerts || onPhone || onChangeDossier || onChangeLot) && (
      <div className="contract-menu-group">
        {props.onAlerts && <Action icon={TriangleAlert} label={props.alertsLabel} onClick={props.onAlerts} />}
        {onPhone && <Action icon={Phone} label="Téléphone" onClick={onPhone} />}
        {onChangeDossier && <Action icon={FolderInput} label="Changer de dossier" onClick={onChangeDossier} />}
        {onChangeLot && <Action icon={ListPlus} label="Changer de lot" onClick={onChangeLot} />}
      </div>
    )}
    {!selectionCount && can("contracts.delete") && <div className="contract-menu-group">
      <Action icon={Trash2} label="Supprimer le contrat…" danger disabled={props.deleteDisabled} onClick={props.onDelete} />
    </div>}
  </>;
}
