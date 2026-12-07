import { z } from "zod";

export const documentAlertsSchema = z.array(z.object({
  document: z.string().trim().min(1),
  status: z.enum(["missing", "illegible"])
}));
export type DocumentAlert = z.infer<typeof documentAlertsSchema>[number];
export const documentAlertLabels = { missing: "Pièce manquante", illegible: "Illisible" };

export function describeDocumentAlerts(alerts: DocumentAlert[] = []) {
  return alerts.map(alert => `${alert.document} · ${documentAlertLabels[alert.status]}`).join("\n");
}

export const identifierAlertSchema = z.enum(["nif_invalid", "nif_name_mismatch", "ninu_invalid", "ninu_name_mismatch"]);
export type IdentifierAlert = z.infer<typeof identifierAlertSchema>;
export const identifierAlertsSchema = z.array(identifierAlertSchema);
export const identifierAlertLabels: Record<IdentifierAlert, string> = {
  nif_invalid: "NIF invalide",
  nif_name_mismatch: "Le NIF ne correspond pas au nom",
  ninu_invalid: "NINU invalide",
  ninu_name_mismatch: "Le NINU ne correspond pas au nom"
};

export function describeIdentifierAlerts(alerts: IdentifierAlert[] = []) {
  return alerts.map(alert => identifierAlertLabels[alert]).join("\n");
}

export function contractAlertCount(contract?: { documentAlerts?: DocumentAlert[]; identifierAlerts?: IdentifierAlert[] } | null) {
  return (contract?.documentAlerts?.length ?? 0) + (contract?.identifierAlerts?.length ?? 0);
}
