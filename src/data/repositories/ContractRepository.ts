import {
  Applicant, UpsertApplicantInput,
  Contract,
  ContractListParams,
  ContractListResult,
  ContractStatus,
  CreateContractInput,
  UpdateContractInput
} from "../types";

export type ImportCreation = { contract: CreateContractInput; applicant: UpsertApplicantInput };
export type ImportedCreation = { contract: Contract; applicant: Applicant };

export interface ContractRepository {
  /** Null means preflight failed before any write. Retry with individual error handling. */
  importCreations?(inputs: ImportCreation[]): Promise<ImportedCreation[] | null>;
  list(params: ContractListParams): Promise<ContractListResult>;
  getById(id: string): Promise<Contract | null>;
  getByIds(ids: string[], workspaceId: string): Promise<Contract[]>;
  create(input: CreateContractInput): Promise<Contract>;
  createMany(inputs: CreateContractInput[]): Promise<Contract[]>;
  update(input: UpdateContractInput, expected?: Contract): Promise<Contract>;
  assignToDossier(
    workspaceId: string,
    contractIds: string[],
    dossierId: string | null
  ): Promise<number>;
  updateStatus(
    workspaceId: string,
    contractIds: string[],
    status: ContractStatus
  ): Promise<number>;
  updateDuration(
    workspaceId: string,
    contractIds: string[],
    durationMonths: number
  ): Promise<number>;
  softDelete(id: string, workspaceId: string, expected?: Contract): Promise<void>;
  restore(id: string, workspaceId: string): Promise<void>;
  permanentlyDelete(id: string, workspaceId: string): Promise<void>;
}
