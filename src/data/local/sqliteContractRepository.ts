import { ContractRepository } from "../repositories/ContractRepository";
import {
  Contract,
  ContractListParams,
  ContractListResult,
  ContractStatus,
  CreateContractInput,
  UpdateContractInput
} from "../types";
import { sqliteApiRequest } from "./sqliteApiClient";
import { formatFirstName, formatLastName } from "../../lib/format";
import { bindContractDraft } from "../../features/settings/draftsCache";

export class SqliteContractRepository implements ContractRepository {
  async list(params: ContractListParams): Promise<ContractListResult> {
    return sqliteApiRequest<ContractListResult>("/contracts/list", {
      method: "POST",
      body: params
    });
  }

  async getById(id: string): Promise<Contract | null> {
    return sqliteApiRequest<Contract | null>(`/contracts/${encodeURIComponent(id)}`);
  }

  async getByIds(ids: string[], workspaceId: string): Promise<Contract[]> {
    return sqliteApiRequest<Contract[]>("/contracts/by-ids", {
      method: "POST",
      body: {
        ids,
        workspaceId
      }
    });
  }

  async create(input: CreateContractInput): Promise<Contract> {
    if (input.annee_fiscale && !input.draftId) input = bindContractDraft(input);
    return sqliteApiRequest<Contract>("/contracts", {
      method: "POST",
      body: {
        ...input,
        firstName: formatFirstName(input.firstName),
        lastName: formatLastName(input.lastName)
      }
    });
  }

  async createMany(inputs: CreateContractInput[]): Promise<Contract[]> {
    const created: Contract[] = [];
    for (const input of inputs) {
      created.push(await this.create(input));
    }
    return created;
  }

  async update(input: UpdateContractInput, expected?: Contract): Promise<Contract> {
    return sqliteApiRequest<Contract>(`/contracts/${encodeURIComponent(input.id)}`, {
      method: "PATCH",
      body: {
        ...input,
        expectedUpdatedAt: expected?.updatedAt,
        firstName: input.firstName ? formatFirstName(input.firstName) : undefined,
        lastName: input.lastName ? formatLastName(input.lastName) : undefined
      }
    });
  }

  async assignToDossier(
    workspaceId: string,
    contractIds: string[],
    dossierId: string | null
  ): Promise<number> {
    return sqliteApiRequest<number>("/contracts/assign-dossier", {
      method: "POST",
      body: {
        workspaceId,
        contractIds,
        dossierId
      }
    });
  }

  async updateStatus(
    workspaceId: string,
    contractIds: string[],
    status: ContractStatus
  ): Promise<number> {
    return sqliteApiRequest<number>("/contracts/update-status", {
      method: "POST",
      body: {
        workspaceId,
        contractIds,
        status
      }
    });
  }

  async updateDuration(
    workspaceId: string,
    contractIds: string[],
    durationMonths: number
  ): Promise<number> {
    return sqliteApiRequest<number>("/contracts/update-duration", {
      method: "POST",
      body: {
        workspaceId,
        contractIds,
        durationMonths
      }
    });
  }

  async softDelete(id: string, workspaceId: string, expected?: Contract): Promise<void> {
    await sqliteApiRequest<{ ok: boolean }>("/contracts/soft-delete", {
      method: "POST",
      body: {
        id,
        workspaceId,
        expectedUpdatedAt: expected?.updatedAt
      }
    });
  }

  async restore(id: string, workspaceId: string): Promise<void> {
    await sqliteApiRequest("/contracts/restore", { method: "POST", body: { id, workspaceId } });
  }

  async permanentlyDelete(id: string, workspaceId: string): Promise<void> {
    await sqliteApiRequest<{ ok: boolean }>("/contracts/permanent-delete", {
      method: "POST",
      body: { id, workspaceId }
    });
  }
}
