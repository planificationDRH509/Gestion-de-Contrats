import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { getDataProvider } from "../../data/dataProvider";
import { getContractFiscalYear } from "../../lib/contractDateFilters";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";
import { useAuth } from "../auth/auth";
import { normalizeContractNif } from "./taskMentions";

export function TaskContractPage() {
  const { nif = "" } = useParams();
  const [params] = useSearchParams();
  const id = params.get("id");
  const { user } = useAuth();
  const workspaceId = user?.workspaceId ?? "";
  const mobile = useIsMobileViewport();
  const query = useQuery({
    queryKey: ["contracts", "task-link", workspaceId, nif, id],
    enabled: Boolean(workspaceId && nif),
    networkMode: "always",
    queryFn: async () => {
      const repository = getDataProvider().contracts;
      const candidates = id ? await repository.getByIds([id], workspaceId)
        : (await repository.list({ workspaceId, query: nif, all: true, sort: "createdAt_desc" })).items;
      const normalizedNif = normalizeContractNif(nif);
      return candidates.filter(contract => !contract.deletedAt && contract.workspaceId === workspaceId &&
        (id ? contract.id === id : normalizeContractNif(contract.nif || contract.applicantId || "") === normalizedNif));
    }
  });

  const matches = query.data ?? [];
  const contract = matches.length === 1 ? matches[0] : null;
  if (contract && !mobile) return <Navigate replace to={`/app/contrats/${encodeURIComponent(contract.id)}`} />;

  return (
    <section className="page-container task-contract-page">
      <Link to="/app/taches" className="task-contract-back"><span className="material-symbols-rounded" aria-hidden="true">arrow_back</span>Mes tâches</Link>
      <h1 className="section-title">{contract ? `${contract.firstName} ${contract.lastName}` : `Contrats · #${nif}`}</h1>
      {query.isError ? <div role="alert">Impossible de charger le contrat. <button type="button" className="btn btn-outline" onClick={() => void query.refetch()}>Réessayer</button></div>
        : query.isPending ? <p role="status">Chargement…</p>
        : contract ? <dl className="task-contract-details">
          <div><dt>NIF</dt><dd>{contract.nif || contract.applicantId}</dd></div>
          <div><dt>Exercice fiscal</dt><dd>{getContractFiscalYear(contract)}</dd></div>
          <div><dt>Poste</dt><dd>{contract.position}</dd></div>
          <div><dt>Affectation</dt><dd>{contract.assignment}</dd></div>
          <div><dt>Durée</dt><dd>{contract.durationMonths} mois</dd></div>
          <div><dt>Contrat</dt><dd>{contract.id}</dd></div>
        </dl> : matches.length > 0 ? <ul className="task-contract-choices" aria-label="Contrats par exercice fiscal">
          {matches.map(row => <li key={row.id}>
            <Link to={{ search: new URLSearchParams({ id: row.id }).toString() }}>
              <strong>{getContractFiscalYear(row)}</strong><span>{row.firstName} {row.lastName} · {row.position}</span>
              <span className="material-symbols-rounded" aria-hidden="true">chevron_right</span>
            </Link>
          </li>)}
        </ul> : <p role="status">Contrat introuvable dans les données disponibles.</p>}
    </section>
  );
}
