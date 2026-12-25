import { Tag } from "../types";

export const POST_IT_MAX_LENGTH = 15;

export type CreateTagInput = {
  workspaceId: string;
  name: string;
  color?: string;
  createdBy?: string | null;
};

export type TagAssignmentChange = {
  action: "add" | "remove";
  workspaceId: string;
  contractIds: string[];
  tagId: string;
};

export interface TagRepository {
  list(workspaceId: string): Promise<Tag[]>;
  create(input: CreateTagInput): Promise<Tag>;
  /** Return only the IDs saved successfully, so the rest can be retried. */
  changeAssignments(change: TagAssignmentChange): Promise<Set<string>>;
  assignToContract(workspaceId: string, contractId: string, tagId: string): Promise<void>;
  removeFromContract(workspaceId: string, contractId: string, tagId: string): Promise<void>;
}
