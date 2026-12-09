import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Contract } from "../../data/types";

const mocks = vi.hoisted(() => ({
  salary: vi.fn((): { data: unknown[] | undefined; error?: Error; fetchStatus?: string } => ({ data: [] })),
  institutions: vi.fn(() => ({ data: [] })),
  prepositions: vi.fn(() => ({ rules: [] })),
  drafts: vi.fn(() => ({ registry: { currentDraftId: "contract-reference-v1", drafts: [{ id: "contract-reference-v1", name: "Original", html: "<p>{{name}}</p>", css: "p { color: black; }" }, { id: "next", name: "Suivant", html: "<h2>{{name}}</h2>", css: "h2 { color: blue; }" }] } })),
  variables: vi.fn((contract: { id: string }) => ({ name: contract.id }))
}));
vi.mock("../salary-grid/salaryGridApi", () => ({ useSalaryGrid: mocks.salary }));
vi.mock("../settings/draftsApi", () => ({ useDrafts: mocks.drafts }));
vi.mock("../settings/ministersApi", () => ({ useMinisters: () => ({ registry: undefined }) }));
vi.mock("../settings/suggestionsApi", () => ({ useInstitutions: mocks.institutions }));
vi.mock("../institutions/institutionPrepositionsApi", () => ({ useInstitutionPrepositions: mocks.prepositions }));
vi.mock("../settings/contractTemplate", () => ({
  buildTemplateVariables: mocks.variables,
  renderTemplate: (html: string, variables: { name: string }) => html.replace("{{name}}", variables.name)
}));
import { ContractDocuments } from "./ContractDocument";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("ContractDocuments", () => {
  it("waits for salary grade preferences before rendering the legacy model", () => {
    const contracts = [{ id: "old", annee_fiscale: "2025-2026" }] as Contract[];
    mocks.salary.mockReturnValueOnce({ data: undefined });
    const view = render(<ContractDocuments contracts={contracts} workspaceId="w" forceLegacyDraft />);
    expect(view.container.querySelector(".contract-document")).toBeNull();
    view.rerender(<ContractDocuments contracts={contracts} workspaceId="w" forceLegacyDraft />);
    expect(view.container.querySelector("#print-contract-old")).toBeInTheDocument();
  });
  it("keeps legacy printing available without a cached grid after a failure or offline pause", () => {
    const old = [{ id: "old", annee_fiscale: "2025-2026" }] as Contract[];
    const recent = [{ id: "recent", annee_fiscale: "2026-2027" }] as Contract[];
    mocks.salary.mockReturnValueOnce({ data: undefined, fetchStatus: "paused" });
    const view = render(<ContractDocuments contracts={old} workspaceId="w" />);
    expect(view.container.querySelector("#print-contract-old")).toBeInTheDocument();
    mocks.salary.mockReturnValueOnce({ data: undefined, error: new Error("offline") });
    view.rerender(<ContractDocuments contracts={recent} workspaceId="w" />);
    expect(view.container.querySelector(".contract-document")).toBeNull();
    mocks.salary.mockReturnValueOnce({ data: undefined, error: new Error("offline") });
    view.rerender(<ContractDocuments contracts={recent} workspaceId="w" forceLegacyDraft />);
    expect(view.container.querySelector("#print-contract-recent")).toBeInTheDocument();
  });
  it("renders mixed drafts with independent scoped styles and keeps unresolved drafts out of print", () => {
    const contracts = [{ id: "old", draftId: "contract-reference-v1" }, { id: "new", draftId: "next" }] as Contract[];
    const view = render(<ContractDocuments contracts={contracts} workspaceId="w" />);
    expect(view.container.querySelectorAll("style")).toHaveLength(2);
    expect(view.container.querySelector("#print-contract-old p")).toHaveTextContent("old");
    expect(view.container.querySelector("#print-contract-new h2")).toHaveTextContent("new");
    expect(view.container.querySelector("#print-contract-new style")).toHaveTextContent('@scope ([data-contract-draft="next"])');
    view.rerender(<ContractDocuments contracts={[...contracts, { id: "missing", draftId: "missing" } as Contract]} workspaceId="w" />);
    expect(view.container.querySelectorAll(".contract-document")).toHaveLength(0);
  });
  it("shares a stylesheet and reference subscriptions for 60 contracts while preserving order and content", () => {
    const contracts = Array.from({ length: 60 }, (_, i) => ({ id: `contract-${i}`, workspaceId: "w" } as Contract));
    const view = render(<ContractDocuments contracts={contracts} workspaceId="w" />);
    expect(view.container.querySelectorAll("style")).toHaveLength(1);
    expect(Array.from(view.container.querySelectorAll(".contract-document p"), node => node.textContent)).toEqual(contracts.map(c => c.id));
    for (const hook of [mocks.salary, mocks.institutions, mocks.prepositions, mocks.drafts]) {
      expect(hook).toHaveBeenCalledOnce();
    }
    expect(mocks.variables).toHaveBeenCalledTimes(60);
  });
});
