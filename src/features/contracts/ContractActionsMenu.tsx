import type { AppPermission } from "../auth/permissions";
import type { Contract } from "../../data/types";

type Props = {
  count: number;
  singleContractAvailable?: boolean;
  documentActionsAvailable?: boolean;
  card?: Pick<Contract, "dossierId">;
  cardLot?: { sealedAt?: string | null };
  lotUnavailable?: boolean;
  label?: string;
  can: (permission: AppPermission) => boolean;
  expanded: boolean;
  onClose: () => void;
  onDetails: () => void;
  onList: (mode: "assign" | "create") => void;
  onDossiers: () => void;
  onNewDossier: () => void;
  onRemoveDossier: () => void;
  onStatus: () => void;
  alertsLabel?: string;
  onAlerts?: () => void;
  onPhone?: () => void;
  onTags: () => void;
  onLetter: () => void;
  deleteDisabled?: boolean;
  onDelete: () => void;
  onPrint: () => void;
  onDuration?: () => void;
  onExport?: () => void;
};
function Action({ icon, label, onClick, danger = false, submenu = false, disabled = false }: {
  icon: string; label: string; onClick: () => void; danger?: boolean; submenu?: boolean; disabled?: boolean;
}) {
  return <button type="button" role="menuitem" className={`context-menu-item contract-action${danger ? " is-danger" : ""}`} onClick={onClick} disabled={disabled}>
    <span className="material-symbols-rounded" aria-hidden="true">{icon}</span><span>{label}</span>
    {submenu && <span className="material-symbols-rounded contract-action-chevron" aria-hidden="true">chevron_right</span>}
  </button>;
}
export function ContractActionsMenu(props: Props) {
  const { count, can } = props;
  const single = count === 1;
  const singleAvailable = single && props.singleContractAvailable !== false;
  const card = singleAvailable ? props.card : undefined;
  const changeDossier = card?.dossierId && can("dossiers.manage");
  const changeLot = card && props.cardLot && can("contracts.edit");
  const showStatus = !card && can("contracts.change_status");
  const showAlerts = singleAvailable && props.onAlerts;
  const onPhone = card && can("contracts.edit") ? props.onPhone : undefined;
  const showTags = !card && can("contracts.edit");
  const onDuration = can("contracts.edit") ? props.onDuration : undefined;
  const showPrint = !card && props.documentActionsAvailable !== false && can("contracts.print");
  return <>
    <div className="contract-menu-heading">
      <div><strong>{count} contrat{single ? "" : "s"}{single ? "" : " sélectionnés"}</strong><small>{props.label ?? "Actions sur la sélection"}</small></div>
      <button type="button" className="icon-btn" onClick={props.onClose} aria-label="Fermer le menu"><span className="material-symbols-rounded" aria-hidden="true">close</span></button>
    </div>
    {(changeDossier || changeLot) && (
      <div className="contract-menu-group">
        {changeDossier && (
          <Action icon="folder_open" label="Changer de dossier" onClick={props.onDossiers} />
        )}
        {changeLot && (
          <Action icon="playlist_add" label="Changer de lot" onClick={() => props.onList("assign")}
            disabled={Boolean(props.cardLot?.sealedAt) || props.lotUnavailable} />
        )}
      </div>
    )}
    {can("contracts.edit") && !card && <div className="contract-menu-group" role="group" aria-label="Lots">
      <div className="contract-menu-label">Lots de contrats</div>
      <Action icon="playlist_add" label="Attribuer à un lot…" onClick={() => props.onList("assign")} />
      <Action icon="add_box" label="Créer un lot avec la sélection…" onClick={() => props.onList("create")} />
    </div>}
    {can("dossiers.manage") && !card && <div className="contract-menu-group" role="group" aria-label="Dossiers">
      <div className="contract-menu-label">Dossiers</div>
      <Action icon="folder_open" label="Attribuer à un dossier" onClick={props.onDossiers} />
      <Action icon="create_new_folder" label="Créer un dossier…" onClick={props.onNewDossier} />
      <Action icon="folder_off" label="Retirer du dossier" onClick={props.onRemoveDossier} />
    </div>}
    {(showStatus || showTags || onDuration || showAlerts || onPhone) && <div className="contract-menu-group" role="group" aria-label="Suivi">
      <div className="contract-menu-label">Suivi</div>
      {showAlerts && <Action icon="warning" label={props.alertsLabel ?? "Alertes"} onClick={showAlerts} />}
      {onPhone && <Action icon="phone" label="Téléphone" onClick={onPhone} />}
      {showStatus && <Action icon="rule" label="Changer l’étape" submenu onClick={props.onStatus} />}
      {showTags && <Action icon="sticky_note_2" label={single ? "Ajouter un Post-it" : "Gérer les Post-it"} submenu onClick={props.onTags} />}
      {onDuration && <Action icon="timer" label="Modifier la durée" submenu onClick={onDuration} />}
    </div>}
    {(singleAvailable || showPrint || (can("contracts.export") && props.onExport)) && <div className="contract-menu-group" role="group" aria-label="Documents">
      <div className="contract-menu-label">Consultation et documents</div>
      {singleAvailable && <Action icon="unfold_more" label={props.expanded ? "Masquer les informations" : "Afficher les informations"} onClick={props.onDetails} />}
      {showPrint && <Action icon="print" label={single ? "Imprimer le contrat" : "Imprimer la sélection"} onClick={props.onPrint} />}
      {can("contracts.export") && props.onExport && <Action icon="download" label="Exporter vers Excel" submenu onClick={props.onExport} />}
      {singleAvailable && <Action icon="description" label="Lettre d’affectation" onClick={props.onLetter} disabled={Boolean(card)} />}
    </div>}
    {(singleAvailable || count > 1) && can("contracts.delete") && <div className="contract-menu-group">
      <Action icon="delete" label={single ? "Supprimer le contrat…" : "Supprimer la sélection…"} danger disabled={props.deleteDisabled} onClick={props.onDelete} />
    </div>}
  </>;
}

/** Right-clicking a selected card keeps the entire selection as the action scope. */
export function contractContextTargets(id: string, selected: string[], selectionScope: boolean) {
  return selectionScope ? selected : [id];
}
