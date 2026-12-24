import { normalizePrintStatus } from "../../data/contractPrintStatus";
import { commentText } from "../../lib/comments";
import { CONTRACT_AUDIT_FIELD_LABELS } from "../../lib/contractAudit";
import type { AuditActor, ContractAuditAction, ContractAuditChange } from "../../data/types";

export const ACTION_LABELS: Record<ContractAuditAction, string> = {
  creation: "Création",
  modification: "Modification",
  status: "Changement d’étape",
  dossier: "Changement de dossier",
  duration: "Changement de durée",
  comment: "Commentaire",
  deletion: "Suppression",
  restoration: "Restauration"
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Brouillon",
  final: "Final",
  saisie: "Saisie",
  liste: "En lot",
  correction: "Correction",
  imprime: "Imprimé",
  signe: "Signé",
  transfere: "Transféré",
  classe: "Classé"
};

function formatValue(field: string, value: ContractAuditChange["newValue"], getDossierLabel?: (id: string) => string) {
  if (value === null || value === "") return "Vide";
  if ((field === "dossierId" || field === "dossier_id") && getDossierLabel) return getDossierLabel(String(value));
  if (field === "commentaire") return commentText(String(value));
  if (field === "status") return STATUS_LABELS[normalizePrintStatus(String(value))] ?? String(value);
  if (field === "salaryNumber") {
    return `${Number(value).toLocaleString("fr-HT")} HTG`;
  }
  if (field === "durationMonths") return `${value} mois`;
  return String(value);
}

export function describeChanges(changes: ContractAuditChange[], getDossierLabel?: (id: string) => string) {
  if (changes.length === 0) return "Enregistrement initial";
  return changes.map((change) => {
    const label = CONTRACT_AUDIT_FIELD_LABELS[change.field] ?? change.field;
    if (change.previousValue === null && change.newValue === null) {
      return label;
    }
    return `${label} : ${formatValue(change.field, change.previousValue, getDossierLabel)} → ${formatValue(change.field, change.newValue, getDossierLabel)}`;
  }).join(" · ");
}

export function displayActorName(actor: AuditActor, usersById: Map<string, string>) {
  const mappedName = actor.id ? usersById.get(actor.id) : null;
  if (mappedName) return mappedName;
  const rawName = actor.name.trim();
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(rawName)) {
    return `Ancien utilisateur · ${rawName.slice(0, 8)}`;
  }
  return rawName || "Utilisateur inconnu";
}
