import { migrateLegacyDraft } from "../../lib/drafts";
import { bindContractDraft } from "../settings/draftsCache";
import { Contract } from "../../data/types";
import { createId } from "../../lib/uuid";
import { bindContractMinister } from "../settings/ministersCache";

import { navigationScope } from "../../lib/navigationState";

function previewKey(workspaceId: string, userId: string) {
  return navigationScope(workspaceId, userId) + "contract.preview";
}

export type DraftContract = Contract & { isDraft: true };

export function saveDraftContract(userId: string, contract: Omit<Contract, "id" | "createdAt" | "updatedAt">) {
  const now = new Date().toISOString();
  const draft: DraftContract = {
    ...bindContractDraft(bindContractMinister(contract)),
    id: createId(),
    createdAt: now,
    updatedAt: now,
    isDraft: true
  };
  sessionStorage.setItem(previewKey(contract.workspaceId, userId), JSON.stringify(draft));
  return draft;
}

export function loadDraftContract(workspaceId: string, userId: string): DraftContract | null {
  const raw = sessionStorage.getItem(previewKey(workspaceId, userId));
  if (!raw) return null;
  return migrateLegacyDraft(JSON.parse(raw) as DraftContract);
}

export function clearDraftContract(workspaceId: string, userId: string) {
  sessionStorage.removeItem(previewKey(workspaceId, userId));
}
