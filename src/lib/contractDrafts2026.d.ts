import type { ContractDraft } from './drafts';
export declare const CONTRACT_DRAFT_IDS_2026: {
    readonly support: "contract-personnel-soutien-2026-v1";
    readonly cabinet: "contract-membre-cabinet-2026-v1";
    readonly other: "contract-autres-categories-2026-v1";
};
export type ContractDraftId2026 = typeof CONTRACT_DRAFT_IDS_2026[keyof typeof CONTRACT_DRAFT_IDS_2026];
export declare const CONTRACT_DRAFTS_2026: readonly (ContractDraft & {
    id: ContractDraftId2026;
})[];
