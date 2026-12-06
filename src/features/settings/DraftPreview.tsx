import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Contract } from "../../data/types";
import { CONTRACT_DRAFT_IDS_2026 } from "../../lib/contractDrafts2026";
import { LEGACY_DRAFT, type ContractTemplate } from "../../lib/drafts";
import { useAuth } from "../auth/auth";
import { useInstitutionPrepositions } from "../institutions/institutionPrepositionsApi";
import { useSalaryGrid } from "../salary-grid/salaryGridApi";
import { buildTemplateVariables, renderTemplate } from "./contractTemplate";
import { extractDraftStyles } from "./draftStyles";
import { useMinisters } from "./ministersApi";
import { useInstitutions } from "./suggestionsApi";

const paperWidth = 8.5 * 96;

export function DraftPreview({ template, contractId }: { template: ContractTemplate; contractId?: string }) {
  const { user } = useAuth();
  const workspaceId = user?.workspaceId ?? "workspace_default";
  const { registry } = useMinisters();
  const minister = registry?.ministers.find(item => item.id === registry.currentMinisterId);
  const { entries } = useSalaryGrid();
  const { data: institutions } = useInstitutions(workspaceId);
  const { rules } = useInstitutionPrepositions();
  const [gender, setGender] = useState<"Femme" | "Homme">("Femme");
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const element = frame.current!;
    const resize = () => setScale(Math.min(1, (element.clientWidth - 20) / paperWidth));
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const preview = useMemo(() => {
    const feminine = gender === "Femme";
    let position = feminine ? "Assistante administrative" : "Assistant administratif";
    if (contractId === CONTRACT_DRAFT_IDS_2026.cabinet) position = "Membre de cabinet";
    if (contractId === CONTRACT_DRAFT_IDS_2026.support) position = feminine ? "Messagère" : "Messager";
    const sample: Contract = {
      id: "sample-0001", workspaceId, applicantId: null, status: "draft", gender,
      firstName: feminine ? "Nadine" : "Jean", lastName: "Pierre", nif: "000-000-000-0", ninu: "0000000000",
      address: "12, Rue des Palmes, Port-au-Prince", position, assignment: "Direction générale",
      salaryNumber: 45000, salaryText: "quarante-cinq mille", durationMonths: 12,
      annee_fiscale: contractId === LEGACY_DRAFT.id ? "2025-2026" : "2026-2027",
      createdAt: "2026-10-01T12:00:00Z", updatedAt: "2026-10-01T12:00:00Z"
    };
    const { html, css } = extractDraftStyles(template);
    const variables = buildTemplateVariables(sample, entries, institutions, rules, minister);
    return { html: renderTemplate(html, variables), css };
  }, [template, contractId, gender, workspaceId, entries, institutions, rules, minister]);

  const srcDoc = `<!doctype html><html lang="fr"><meta charset="utf-8"><style>
    html { background: #f2f2f0; color: #161616; }
    body { width: 8.5in; margin: 8px auto; background: white; zoom: ${scale}; }
    ${preview.css}
    </style><body>${preview.html}</body></html>`;

  return (
    <div className="draft-preview">
      <div className="draft-preview-tools">
        <select className="select" aria-label="Sexe pour l’aperçu" value={gender} onChange={event => setGender(event.target.value as typeof gender)}>
          <option>Femme</option>
          <option>Homme</option>
        </select>
      </div>
      <iframe title="Aperçu du draft" ref={frame} sandbox="" srcDoc={srcDoc} />
    </div>
  );
}
