import type { DatabaseSync } from 'node:sqlite';
import { type DraftRegistry } from '../src/lib/drafts';
export declare function initializeDrafts(db: DatabaseSync): void;
export declare function readDrafts(db: DatabaseSync): DraftRegistry;
export declare function selectContractDraft(db: DatabaseSync, requestedId?: string | null): string;
export declare function manageDrafts(db: DatabaseSync, input: Record<string, unknown>, role?: string | null): DraftRegistry;
