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
