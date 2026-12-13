import { useMemo } from "react";
import { Link } from "react-router-dom";
import { readComments, type CommentEntry } from "../../lib/comments";
import { getContractFiscalYear } from "../../lib/contractDateFilters";
import { useContractsList } from "../contracts/contractsApi";
import { useDossiersList } from "../dossiers/dossiersApi";

type PersonalComment = { entry: CommentEntry; key: string; label: string; detail?: string; link?: string };

const dateFormat = new Intl.DateTimeFormat("fr-HT", { dateStyle: "medium", timeStyle: "short" });

export function MyCommentsSection({ workspaceId, userId }: { workspaceId: string; userId: string }) {
  // Read the originals across all exercises, including locally queued changes.
  // Ownership of the contract or dossier is independent of authorship.
  const contracts = useContractsList({ workspaceId, all: true, sort: "createdAt_desc" });
  const dossiers = useDossiersList(workspaceId);
  const items = useMemo(() => {
    const comments: PersonalComment[] = [];
    for (const contract of contracts.data?.items ?? []) {
      if (!contract.commentaire || contract.workspaceId !== workspaceId || contract.deletedAt) continue;
      for (const entry of readComments(contract.commentaire, contract.auditHistory)) {
        if (entry.kind !== "user" || entry.authorId !== userId) continue;
        const nif = contract.nif || contract.applicantId;
        comments.push({
          entry, key: `contract:${contract.id}:${entry.id}`,
          label: `${contract.firstName} ${contract.lastName}`.trim(),
          detail: [nif, getContractFiscalYear(contract)].filter(Boolean).join(" · "),
          link: `/app/taches/contrat/${encodeURIComponent(nif || contract.id)}?${new URLSearchParams({ id: contract.id })}`
        });
      }
    }
    for (const dossier of dossiers.data ?? []) {
      if (!dossier.comment || dossier.workspaceId !== workspaceId || dossier.deletedAt) continue;
      for (const entry of readComments(dossier.comment)) {
        if (entry.kind !== "user" || entry.authorId !== userId) continue;
        comments.push({ entry, key: `folder:${dossier.id}:${entry.id}`, label: dossier.name });
      }
    }
    return comments.sort((a, b) => (b.entry.createdAt ?? "").localeCompare(a.entry.createdAt ?? ""));
  }, [contracts.data, dossiers.data, userId, workspaceId]);

  return <section className="tasks-content" aria-label="Mes commentaires">
    {(contracts.isError || dossiers.isError) && <p role="alert">Impossible de charger tous les commentaires.</p>}
    {!items.length && !contracts.isError && !dossiers.isError && <div className="tasks-empty-state" role="status">
      {contracts.isLoading || dossiers.isLoading ? "Chargement…" : "Aucun commentaire"}
    </div>}
    <div className="notes-grid">
      {items.map(({ key, entry, label, detail, link }) => <article className="note-card personal-comment" key={key}>
        <header>
          <span className="material-symbols-rounded" aria-hidden="true">{link ? "description" : "folder"}</span>
          {link ? <Link to={link}>{label}<small>{detail}</small></Link> : <strong>{label}</strong>}
        </header>
        <p>{entry.text}</p>
        <footer>
          <span>{entry.authorName}</span>
          {entry.createdAt && <time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))}</time>}
        </footer>
      </article>)}
    </div>
  </section>;
}
