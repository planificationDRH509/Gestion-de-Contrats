import { useMemo, useState } from "react";
import { Building2, BriefcaseBusiness, Search } from "lucide-react";
import { useAuth } from "../auth/auth";
import { normalizeSuggestionGrammarValue as fold } from "../../lib/suggestionPrefixes";
import { useLocalSpelling } from "./localSpelling";
import type { Finding, Kind } from "./spelling";
import "./spelling.css";

const kinds = { position: "Fonctions", institution: "Institutions" };
const filters = { all: "Tout", ...kinds };
const formatContracts = (count: number) => count.toLocaleString("fr") + (count === 1 ? " contrat" : " contrats");

// Mark the differing portion, including whitespace, without altering either string.
function comparison(a: string, b: string) {
  let start = 0, end = 0;
  const length = Math.min(a.length, b.length);
  while (start < length && a[start] === b[start]) start++;
  while (end < length - start && a[a.length - end - 1] === b[b.length - end - 1]) end++;
  while (start && /\p{L}/u.test(a[start - 1])) start--;
  while (end && /\p{L}/u.test(a[a.length - end])) end--;
  return <span className="spelling-label">{a.slice(0, start)}<mark>{a.slice(start, a.length - end)}</mark>{a.slice(a.length - end)}</span>;
}

function SpellingRow({ finding }: { finding: Finding }) {
  const { kind, original, proposed, contracts, sources, matchingContracts, reasons, example } = finding;
  const Icon = kind === "position" ? BriefcaseBusiness : Building2;
  return <tr>
    <td>
      {comparison(original, proposed)}
      <small>{[...(contracts ? [formatContracts(contracts)] : []), ...sources].join(" · ")}</small>
    </td>
    <td>
      {comparison(proposed, original)}
      {matchingContracts > 0 && <small>{formatContracts(matchingContracts)}</small>}
      {example && <small>« {example.term} » · {formatContracts(example.contracts)}</small>}
    </td>
    <td>
      <span className="spelling-kind"><Icon size={15} aria-hidden />{kind === "position" ? "Fonction" : "Institution"}</span>
      <small>{reasons.join(" · ")}</small>
    </td>
  </tr>;
}

export default function SpellingPage() {
  const { user } = useAuth();
  const workspaceId = user?.workspaceId ?? "";
  const [kind, setKind] = useState<Kind | "all">("all");
  const [search, setSearch] = useState("");
  const query = useLocalSpelling(workspaceId);
  const report = query.isFetchedAfterMount ? query.data : undefined;
  const { results, counts } = useMemo(() => {
    const needle = fold(search);
    const counts = { all: 0, position: 0, institution: 0 };
    const results = (report?.findings ?? []).filter(finding => {
      if (needle && !fold(finding.original).includes(needle) && !fold(finding.proposed).includes(needle)) return false;
      counts.all++;
      counts[finding.kind]++;
      return kind === "all" || kind === finding.kind;
    });
    return { results, counts };
  }, [report, search, kind]);

  return <section className="page-container spelling-page">
    <header className="section-header">
      <div>
        <span className="page-eyebrow">Paramètres</span>
        <h1 className="section-title">Orthographe</h1>
      </div>
      {report && <span className="spelling-total">{formatContracts(report.total)} · Tous les exercices</span>}
    </header>
    {query.isError ? <div role="alert">Analyse indisponible. <button className="btn" onClick={() => void query.refetch()}>Réessayer</button></div>
      : !report ? <div role="status">Analyse en cours…</div> : <>
        {report.partial && <div role="status" className="spelling-partial">Données locales incomplètes</div>}
        <div className="spelling-toolbar">
          <div className="spelling-filters" role="group" aria-label="Type de libellé">
            {(Object.keys(filters) as (keyof typeof filters)[]).map(key =>
              <button key={key} type="button" aria-pressed={kind === key} onClick={() => setKind(key)}>
                {filters[key]} <span>{counts[key]}</span>
              </button>)}
          </div>
          <label className="spelling-search">
            <Search size={16} aria-hidden />
            <input className="input" type="search" aria-label="Rechercher" placeholder="Rechercher" value={search}
              onChange={event => setSearch(event.target.value)} />
          </label>
        </div>
        {results.length ? <div className="spelling-table">
          <table aria-label="Corrections proposées">
            <thead><tr><th>Libellé actuel</th><th>Correction proposée</th><th>Type et motif</th></tr></thead>
            <tbody>{results.map(finding => <SpellingRow key={finding.kind + finding.original} finding={finding} />)}</tbody>
          </table>
        </div> : <div role="status" className="spelling-empty">{search.trim() || kind !== "all"
          ? "Aucun résultat" : report.partial ? "Aucune proposition sur les données disponibles" : "Aucune faute repérée"}</div>}
      </>}
  </section>;
}
