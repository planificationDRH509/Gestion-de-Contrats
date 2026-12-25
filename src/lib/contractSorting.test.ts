import { describe, expect, it } from "vitest";
import type { Contract } from "../data/types";
import { parseContractAudit } from "./contractAudit";
import { compareContracts, orderContractsByIds, sortContracts } from "./contractSorting";

function contract(id: string, nif: string, lastName = id): Contract {
  return {
    id,
    workspaceId: "workspace-1",
    applicantId: null,
    status: "saisie",
    gender: "Homme",
    firstName: "Jean",
    lastName,
    nif,
    ninu: null,
    address: "",
    position: "",
    assignment: "",
    salaryNumber: 0,
    salaryText: "",
    durationMonths: 12,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
  };
}

describe("contract sorting", () => {
  it("ignores filing-only events but counts a change to the workplace in a mixed operation", () => {
    const created = "2026-01-01T10:00:00Z";
    const filed = "2026-01-03T10:00:00Z";
    const filing = { action: "modification", at: filed, changes: [
      "status", "dossier_id", "listId", "lotId", "tagIds", "post-it", "files", "attachmentId", "commentaire"
    ].map(field => ({ field })) };
    const original = { ...contract("a", "1"), createdAt: created, modifiedAt: filed };
    const items = [
      { ...original, auditHistory: parseContractAudit({ version: 2, entries: [filing] }) },
      { ...original, id: "b", auditHistory: parseContractAudit({ version: 2, entries: [
        { action: "dossier", at: filed, changes: [] }
      ] }) },
      { ...original, id: "c", auditHistory: parseContractAudit({ createdAt: created,
        updates: [{ updatedAt: filed, changes: ["dossierId", "tags"] }] }) },
      { ...original, id: "d", modifiedAt: "2026-01-02T10:05:00Z" },
      { ...original, id: "e", auditHistory: parseContractAudit({ version: 2, entries: [
        { action: "dossier", at: "2026-01-02T10:06:00Z", changes: [{ field: "dossierId" }, { field: "assignment" }] },
        filing
      ] }) }
    ];
    expect(sortContracts(items, "modifiedAt_desc").map(item => item.id)).toEqual(["e", "d", "a", "b", "c"]);
  });

  it("ignores status and comment edits and orders mixed edits by instant, even within a second", () => {
    const status = { action: "status", at: "2026-01-10T16:00:00Z", changes: [{ field: "status" }] };
    const edited = (id: string, entries: unknown[]) => ({
      ...contract(id, id), modifiedAt: status.at, updatedAt: status.at,
      auditHistory: parseContractAudit({ version: 2, entries })
    });
    const items = [
      edited("a", [status, { ...status, action: "modification" }]),
      edited("b", [
        { action: "comment", at: "2026-01-02T10:06:00Z", changes: [{ field: "commentaire" }] },
        { action: "comment", at: "2026-01-02T10:05:00.200Z", changes: [{ field: "commentaire" }, { field: "salaryNumber" }] },
        { action: "modification", at: "2026-01-02T10:04:59Z", changes: [{ field: "position" }] },
        status
      ]),
      edited("z", [{ ...status, at: "2026-01-02T05:05:00.201-05:00",
        changes: [{ field: "status" }, { field: "durationMonths" }] }, status]),
      edited("c", [{ ...status, changes: [] }, { action: "comment", at: status.at, changes: [] }]),
      { ...contract("d", "d"), updatedAt: "2026-01-02T10:04:00Z" }
    ];
    const sorted = sortContracts(items, "modifiedAt_desc");
    expect(sorted.map(item => item.id)).toEqual(["z", "b", "d", "a", "c"]);
    expect([...items].sort((a, b) => compareContracts(a, b, "modifiedAt_desc"))).toEqual(sorted);
  });

  it("orders by edit time before upload time, falling back to legacy dates and breaking ties by id", () => {
    const contracts = [
      { ...contract("c", "3"), modifiedAt: "2026-01-02T10:00:00Z", updatedAt: "2026-01-05T00:00:00Z" },
      { ...contract("b", "2"), modifiedAt: null, updatedAt: "2026-01-02T10:00:00Z" },
      { ...contract("d", "4"), modifiedAt: "2026-01-02T06:00:00-05:00" },
      { ...contract("a", "1"), updatedAt: "" }
    ];

    expect(sortContracts(contracts, "modifiedAt_desc").map(({ id }) => id)).toEqual(["d", "b", "c", "a"]);
  });

  it("compares surnames first, then given names, with French case and accent handling", () => {
    const contracts = [
      { ...contract("c", "3", "Jean Baptiste"), firstName: "Anne" },
      { ...contract("b", "2", "JEAN"), firstName: "Zoé" },
      { ...contract("a", "1", " jean "), firstName: "Anne" },
      { ...contract("d", "4", "Durand"), firstName: "Émile" }
    ];
    expect(sortContracts(contracts, "name_asc").map(({ id }) => id)).toEqual(["d", "a", "b", "c"]);
    expect(sortContracts(contracts, "name_desc").map(({ id }) => id)).toEqual(["c", "b", "a", "d"]);
  });

  it("sorts NIF values numerically in both directions", () => {
    const contracts = [contract("b", "100-000-000-0"), contract("a", "020-000-000-0")];

    expect(sortContracts(contracts, "nif_asc").map(({ id }) => id)).toEqual(["a", "b"]);
    expect(sortContracts(contracts, "nif_desc").map(({ id }) => id)).toEqual(["b", "a"]);
  });

  it("restores the exact order requested for group printing", () => {
    const contracts = [contract("a", "1"), contract("b", "2"), contract("c", "3")];

    expect(orderContractsByIds(contracts, ["c", "a", "b"]).map(({ id }) => id)).toEqual([
      "c",
      "a",
      "b"
    ]);
  });
});
