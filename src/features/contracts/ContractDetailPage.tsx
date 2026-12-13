import { ContractPager } from "./ContractPager";
import { RestrictionWarning } from "../restrictions/RestrictionRegistry";
import { useNavigate, useParams } from "react-router-dom";
import { useContract } from "./contractsApi";
import { ContractDocument } from "./ContractDocument";
import { useAuth } from "../auth/auth";
import { getDossierPath } from "../../lib/dossier";
import { useDossiersList } from "../dossiers/dossiersApi";

export function ContractDetailPage() {
  const { contractId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data, isLoading } = useContract(contractId);
  const { data: dossiers = [] } = useDossiersList(user?.workspaceId ?? "");

  if (isLoading) {
    return <div className="card">Chargement…</div>;
  }

  if (!data) {
    return <div className="card">Contrat introuvable.</div>;
  }

  const dossier = data.dossierId
    ? dossiers.find((item) => item.id === data.dossierId) ?? null
    : null;

  return (
    <div className="page-container">
      <div className="section-header page-header">
        <div>
          <span className="page-eyebrow">Contrats</span>
          <h1 className="section-title">Aperçu du contrat</h1>
          <div className="section-subtitle">Consultation du document finalisé.</div>
          {dossier && (
            <div style={{ marginTop: "12px" }}>
              <span className={`badge ${dossier.priority === "urgence" ? "warning" : "success"}`} style={{ borderRadius: '8px' }}>
                <span className="material-symbols-rounded" style={{ fontSize: '16px' }}>folder_open</span>
                Dossier: {getDossierPath(dossiers, dossier.id)}
                {dossier.isEphemeral && " · Éphémère"}
                {dossier.priority === "urgence" && " · URGENCE"}
              </span>
            </div>
          )}
        </div>
        <div className="toolbar">
          <button className="btn btn-outline" onClick={() => window.history.state?.idx > 0 ? navigate(-1) : navigate("/app/contrats", { replace: true })}>
            <span className="material-symbols-rounded">arrow_back</span>
            Retour
          </button>
          <ContractPager id={data.id} />
          <div className="nav-divider" style={{ height: '24px', margin: '0 8px' }} />
          <button
            className="btn btn-primary"
            onClick={() => navigate(`/app/contrats/print?ids=${data.id}`)}
          >
            <span className="material-symbols-rounded">print</span>
            Imprimer
          </button>
        </div>
      </div>

      <RestrictionWarning nif={data.nif || data.applicantId} />
      <div className="preview-stage" data-theme="light">
        <div className="paper-sheet">
          <ContractDocument contract={data} />
        </div>
      </div>
    </div>
  );
}
