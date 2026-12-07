import { z } from "zod";
export var documentAlertsSchema = z.array(z.object({
    document: z.string().trim().min(1),
    status: z.enum(["missing", "illegible"])
}));
export var documentAlertLabels = { missing: "Pièce manquante", illegible: "Illisible" };
export function describeDocumentAlerts(alerts) {
    if (alerts === void 0) { alerts = []; }
    return alerts.map(function (alert) { return "".concat(alert.document, " \u00B7 ").concat(documentAlertLabels[alert.status]); }).join("\n");
}
