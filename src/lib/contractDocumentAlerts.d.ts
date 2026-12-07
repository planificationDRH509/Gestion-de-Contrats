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
