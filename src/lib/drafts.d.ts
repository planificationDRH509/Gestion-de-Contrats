export type ContractTemplate = {
    html: string;
    css: string;
};
export type ContractDraft = ContractTemplate & {
    id: string;
    name: string;
};
export type DraftRegistry = {
    drafts: ContractDraft[];
    currentDraftId: string;
};
export type DraftCommand = {
    action: 'add';
    draft: ContractDraft;
} | {
    action: 'select';
    draftId: string;
    expectedDraftId: string;
};
export declare const LEGACY_DRAFT: ContractDraft;
export declare function validateDraft(value: ContractDraft): ContractDraft;
export declare function findContractDraft(contract: {
    draftId?: string;
}, registry?: DraftRegistry): ContractDraft | undefined;
/** Old contracts and pending requests always belong to the original draft. */
export declare function migrateLegacyDraft<T extends {
    draftId?: string;
}>(contract: T): T & {
    draftId: string;
};
