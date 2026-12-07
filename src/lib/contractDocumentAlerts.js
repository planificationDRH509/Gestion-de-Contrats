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
export var identifierAlertSchema = z.enum(["nif_invalid", "nif_name_mismatch", "ninu_invalid", "ninu_name_mismatch"]);
export var identifierAlertsSchema = z.array(identifierAlertSchema);
export var identifierAlertLabels = {
    nif_invalid: "NIF invalide",
    nif_name_mismatch: "Le NIF ne correspond pas au nom",
    ninu_invalid: "NINU invalide",
    ninu_name_mismatch: "Le NINU ne correspond pas au nom"
};
export function describeIdentifierAlerts(alerts) {
    if (alerts === void 0) { alerts = []; }
    return alerts.map(function (alert) { return identifierAlertLabels[alert]; }).join("\n");
}
export function contractAlertCount(contract) {
    var _a, _b, _c, _d;
    return ((_b = (_a = contract === null || contract === void 0 ? void 0 : contract.documentAlerts) === null || _a === void 0 ? void 0 : _a.length) !== null && _b !== void 0 ? _b : 0) + ((_d = (_c = contract === null || contract === void 0 ? void 0 : contract.identifierAlerts) === null || _c === void 0 ? void 0 : _c.length) !== null && _d !== void 0 ? _d : 0);
}
