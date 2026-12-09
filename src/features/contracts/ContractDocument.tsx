import { extractDraftStyles } from "../settings/draftStyles";
import { useDrafts } from "../settings/draftsApi";
import { resolveContractDraft, salaryGridForDocuments } from "./contractDraftSelection";
import { ContractMandateAlert } from "./ContractMandateAlert";
import { ContractTemplateBody } from "./ContractTemplateBody";
import { useSalaryGrid } from "../salary-grid/salaryGridApi";
import { useMinisters } from "../settings/ministersApi";
import { findContractMinister } from "../../lib/ministers";
import { Fragment, memo, useMemo } from "react";
import { Contract } from "../../data/types";
import { useInstitutions } from "../settings/suggestionsApi";
import { useInstitutionPrepositions } from "../institutions/institutionPrepositionsApi";
import {
  buildTemplateVariables,
  renderTemplate
} from "../settings/contractTemplate";

export const CONTRACT_PAGES = [1, 2, 3, 4] as const;
export type ContractPageSelection = readonly (typeof CONTRACT_PAGES[number])[];

export function ContractDocument({
  contract,
  pageSelection = CONTRACT_PAGES
}: {
  contract: Contract;
  pageSelection?: ContractPageSelection;
}) {
  return <ContractDocuments contracts={[contract]} workspaceId={contract.workspaceId} pageSelection={pageSelection} />;
}

// A print batch shares reference subscriptions and one scoped stylesheet per draft.
export function ContractDocuments({
  contracts,
  workspaceId,
  pageSelection = CONTRACT_PAGES,
  forceLegacyDraft = false
}: {
  contracts: Contract[];
  workspaceId: string;
  pageSelection?: ContractPageSelection;
  forceLegacyDraft?: boolean;
}) {
  const { data: grid, error: salaryError, fetchStatus } = useSalaryGrid();
  const gridUnavailable = Boolean(salaryError) || fetchStatus === "paused";
  const salaryGrid = salaryGridForDocuments(contracts, grid, gridUnavailable, forceLegacyDraft);
  const { registry, error: ministersError } = useMinisters();
  const { data: institutions } = useInstitutions(workspaceId);
  const { rules: prepositions } = useInstitutionPrepositions();
  const { registry: drafts, error: draftsError } = useDrafts();
  const selectedDrafts = useMemo(
    () => contracts.map(contract => resolveContractDraft(contract, drafts, salaryGrid, forceLegacyDraft)),
    [contracts, drafts, salaryGrid, forceLegacyDraft]
  );

  const documents = useMemo(() => {
    if (!salaryGrid) return [];
    const renderedDrafts = new Map<string, ReturnType<typeof extractDraftStyles>>();
    return contracts.map((contract, index) => {
      const minister = findContractMinister(contract, registry);
      const draft = selectedDrafts[index];
      if (!minister || !draft) return null;
      const firstOfDraft = !renderedDrafts.has(draft.id);
      const template = renderedDrafts.get(draft.id) ?? extractDraftStyles(draft);
      renderedDrafts.set(draft.id, template);
      const variables = buildTemplateVariables(contract, salaryGrid, institutions, prepositions, minister);
      return { id: contract.id, contract, minister, draft, css: firstOfDraft ? template.css : undefined, html: renderTemplate(template.html, variables as Record<string, string>) };
    });
  }, [contracts, selectedDrafts, salaryGrid, institutions, prepositions, registry]);

  if (!salaryGrid) {
    return <p role="status">{gridUnavailable ? "Grille salariale indisponible." : "Chargement de la grille salariale…"}</p>;
  }
  if (selectedDrafts.some(draft => !draft)) return <p role="alert">{draftsError ? "Impossible de charger le draft de ce contrat." : "Chargement des drafts…"}</p>;

  if (documents.some(document => !document)) return <p role="alert">{ministersError ? "Impossible de charger le ministre de ce contrat." : "Chargement des ministres…"}</p>;

  return (
    <>
      {documents.map((document) => (
        <Fragment key={document!.id}>
          <ContractMandateAlert contract={document!.contract} minister={document!.minister} />
          <RenderedContractDocument
            contractId={document!.id}
            html={document!.html}
            draftId={document!.draft.id}
            css={document!.css}
            pageSelection={pageSelection}
          />
        </Fragment>
      ))}
    </>
  );
}

const RenderedContractDocument = memo(function RenderedContractDocument({
  contractId,
  draftId,
  html,
  css,
  pageSelection
}: {
  contractId: string;
  draftId: string;
  html: string;
  css?: string;
  pageSelection: ContractPageSelection;
}) {
  return (
    <div
      id={`print-contract-${contractId}`}
      tabIndex={-1}
      className="contract-document"
      data-contract-draft={draftId}
      data-theme="light"
      data-contract-page-selection={pageSelection.join(" ")}
      data-first-selected-page={Math.min(...pageSelection)}
    >
      {css !== undefined && <style>{`@scope ([data-contract-draft="${draftId}"]) { ${css} }`}</style>}
      <ContractTemplateBody html={html} />
    </div>
  );
});
