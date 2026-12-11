import { useEffect, useState } from "react";
import { useAuth, type AuthUser } from "../auth/auth";
import { useAppUsers } from "../auth/usersApi";
import { useDossiersList } from "../dossiers/dossiersApi";
import { ContractsImportModal } from "../contracts/ContractsImportModal";
import { useImportReportSync } from "../contracts/useImportReportSync";
import { listImportReports, type ImportReport } from "../contracts/contractImportReport";

const dateFormat = new Intl.DateTimeFormat("fr-HT", { dateStyle: "medium", timeStyle: "short" });

export function ImportReportsSection({ user }: { user: AuthUser }) {
  const { can } = useAuth();
  const sync = useImportReportSync();
  const [reports, setReports] = useState<ImportReport[]>();
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState("");

  useEffect(() => {
    let active = true;
    listImportReports(user.workspaceId, user.id).then(items => {
      if (active) { setReports(items); setError(""); }
    }).catch(error => {
      if (active) setError(error instanceof Error ? error.message : "Impossible de lire les rapports.");
    });
    return () => { active = false; };
  }, [user.workspaceId, user.id, sync.dataUpdatedAt, sync.errorUpdatedAt]);

  return <section className="tasks-content" aria-label="Rapports">
    {sync.isError && <div className="form-error" role="status">
      Synchronisation des rapports en attente.{" "}
      <button type="button" className="btn btn-outline" disabled={sync.isFetching}
        onClick={() => void sync.refetch()}>Réessayer</button>
    </div>}
    {error ? <div className="form-error" role="alert">{error}</div>
      : !reports || (!reports.length && sync.isFetching) ? <div role="status" className="tasks-loading">Chargement…</div>
      : reports.length === 0 ? <div className="tasks-empty-state">
        <span className="material-symbols-rounded" aria-hidden="true">description</span><h2>Aucun rapport</h2>
      </div> : reports.map(report => <article className="note-card import-report" key={report.id}>
        <h2>{report.dossier || "Import Excel"} · {report.fiscalYear}</h2>
        <details>
          <summary>{report.issues.length} {report.issues.length === 1 ? "ligne en erreur" : "lignes en erreur"}</summary>
          <ul>{report.issues.map(issue => <li key={issue.rowNumber}>
            <strong>Ligne {issue.rowNumber}{issue.name && ` · ${issue.name}`}</strong>
            <div>{issue.messages.join(" ")}</div>
          </li>)}</ul>
        </details>
        <footer>
          <time dateTime={report.savedAt}>{dateFormat.format(new Date(report.savedAt))}</time>
          {can("contracts.import") && <button className="btn btn-outline" type="button"
            disabled={sync.isFetching} onClick={() => setOpenId(report.id)}>Reprendre l’import</button>}
        </footer>
      </article>)}
    {openId && can("contracts.import") && <ReportImport user={user} reportId={openId} onClose={() => setOpenId("")} />}
  </section>;
}

function ReportImport({ user, reportId, onClose }: { user: AuthUser; reportId: string; onClose: () => void }) {
  const { data: dossiers = [] } = useDossiersList(user.workspaceId);
  const { data: appUsers = [] } = useAppUsers();
  return <ContractsImportModal isOpen reportId={reportId} workspaceId={user.workspaceId}
    currentUserId={user.id} currentUserName={user.name} dossiers={dossiers} appUsers={appUsers}
    existingContracts={[]} onClose={onClose} onImported={() => {}} />;
}
