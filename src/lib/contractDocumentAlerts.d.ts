import { z } from "zod";
export declare const documentAlertsSchema: z.ZodArray<z.ZodObject<{
    document: z.ZodString;
    status: z.ZodEnum<["missing", "illegible"]>;
}, "strip", z.ZodTypeAny, {
    status: "missing" | "illegible";
    document: string;
}, {
    status: "missing" | "illegible";
    document: string;
}>, "many">;
export type DocumentAlert = z.infer<typeof documentAlertsSchema>[number];
export declare const documentAlertLabels: {
    missing: string;
    illegible: string;
};
export declare function describeDocumentAlerts(alerts?: DocumentAlert[]): string;
export declare const identifierAlertSchema: z.ZodEnum<["nif_invalid", "nif_name_mismatch", "ninu_invalid", "ninu_name_mismatch"]>;
export type IdentifierAlert = z.infer<typeof identifierAlertSchema>;
export declare const identifierAlertsSchema: z.ZodArray<z.ZodEnum<["nif_invalid", "nif_name_mismatch", "ninu_invalid", "ninu_name_mismatch"]>, "many">;
export declare const identifierAlertLabels: Record<IdentifierAlert, string>;
export declare function describeIdentifierAlerts(alerts?: IdentifierAlert[]): string;
export declare function contractAlertCount(contract?: {
    documentAlerts?: DocumentAlert[];
    identifierAlerts?: IdentifierAlert[];
} | null): number;
