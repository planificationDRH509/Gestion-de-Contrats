type Edit = {
    action: string;
    changes: {
        field: string;
    }[];
};
type ContractDates = {
    createdAt: string;
    updatedAt: string;
    modifiedAt?: string | null;
    auditHistory?: {
        initialModifiedAt?: string;
        entries: (Edit & {
            at: string;
        })[];
    };
};
export declare function isIgnoredContractChange({ action, changes }: Edit): boolean;
/** Keep the sync clock independent of the date used for the contract list. */
export declare function contractModificationTime(contract: ContractDates): number;
export declare function sortByContractModification<T extends ContractDates & {
    id: string;
}>(contracts: T[]): T[];
export {};
