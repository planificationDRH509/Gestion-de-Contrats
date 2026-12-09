export declare function getFiscalYearForDate(date: Date): string;
export declare function parseFiscalYear(fiscalYear?: string | null): {
    startYear: number;
    endYear: number;
} | null;
export declare function getContractFiscalYear(contract: {
    createdAt: string;
    annee_fiscale?: string | null;
}): string;
