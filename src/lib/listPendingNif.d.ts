/** Keep leading zeroes, including the nine-digit format present in older contracts. */
export declare function listNifKey(value: string): string | null;
export declare function pendingNifChanges(pending?: string[], resolved?: string): string[];
export declare function updatePendingNifs(current: string[], added: string[], resolved: string | undefined, memberNifs: (string | null | undefined)[]): string[];
export declare function checkPendingDecision(current: string[], resolved: string | undefined, ids: string[], action: string): void;
