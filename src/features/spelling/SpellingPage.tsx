import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowRight, Building2, BriefcaseBusiness, Check, ExternalLink, Search, X } from "lucide-react";
import { useAuth } from "../auth/auth";
import { normalizeSuggestionGrammarValue as fold } from "../../lib/suggestionPrefixes";
import { useLocalSpelling } from "./localSpelling";
import { applySpelling, prepareSpelling, type SpellingCorrection, type SpellingPlan, type SpellingSelection } from "./applySpelling";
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

const findingKey = (finding: Finding) => JSON.stringify([finding.kind, finding.original, finding.proposed]);

function SpellingRow({ finding, actions, onApply, busy, checked, onSelect }: {
  finding: Finding; actions: boolean; onApply?: () => void; busy: boolean;
  checked: boolean; onSelect: (checked: boolean) => void;
}) {
  const { kind, original, proposed, contracts, sources, matchingContracts, reasons, example } = finding;
  const Icon = kind === "position" ? BriefcaseBusiness : Building2;
  return <tr className={checked ? "spelling-selected" : undefined}>
    <td>
      <div className="spelling-source">
        {actions && <input type="checkbox" aria-label={"Sélectionner " + original} disabled={busy || !onApply}
          checked={checked} onChange={event => onSelect(event.target.checked)} />}
        <div>
          {comparison(original, proposed)}
          <small>{[...(contracts ? [formatContracts(contracts)] : []), ...sources].join(" · ")}</small>
        </div>
      </div>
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
    {actions && <td className="spelling-action">{onApply &&
      <button type="button" className="btn btn-outline" onClick={onApply} disabled={busy}>Appliquer</button>}</td>}
  </tr>;
}

function defaultSelection(plan: SpellingPlan): SpellingSelection {
  return {
    contracts: plan.contracts.length > 0,
    references: !plan.finding.contracts && !!plan.references.length && !plan.referenceError,
    grid: !plan.finding.contracts && !plan.references.length && !!plan.grid.length
  };
}

function CorrectionChoice({ plan, selection, setSelection, busy, multiple }: SpellingCorrection & {
  setSelection: (selection: SpellingSelection) => void; busy: boolean; multiple: boolean;
}) {
  const { finding, printed, sealed, references, grid, referenceError, linked } = plan;
  const count = plan.contracts.length;
  const { original, proposed } = finding;
  const Arrow = multiple ? ArrowRight : ArrowDown;
  return <div className="spelling-choice">
    <div className="spelling-change">
      {comparison(original, proposed)}
      <Arrow size={16} aria-hidden />
      {comparison(proposed, original)}
    </div>
    <fieldset disabled={busy} aria-label={original}>
      {count > 0 && <label>
        <input type="checkbox" checked={selection.contracts} onChange={event => {
          const contracts = event.target.checked;
          setSelection({ ...selection, contracts, references: selection.references && (!linked || contracts) });
        }} />
        {formatContracts(count)}{!multiple && " · Tous les exercices"}
      </label>}
      {!plan.bulk && selection.contracts && printed > 0 && <small>{formatContracts(printed)} à réimprimer</small>}
      {sealed > 0 && <small>{formatContracts(sealed)} en lot scellé · {sealed === 1 ? "exclu" : "exclus"}</small>}
      {plan.unverified > 0 && <small>{formatContracts(plan.unverified)} · lot à vérifier</small>}
      {references.length > 0 && <label>
        <input type="checkbox" checked={selection.references} disabled={!!referenceError}
          onChange={event => setSelection({ ...selection, references: event.target.checked,
            contracts: selection.contracts || (event.target.checked && linked) })} />
        {finding.kind === "position" ? "Suggestions" : linked ? "Catalogue et affectations liées" : "Catalogue des institutions"} ({references.length})
      </label>}
      {referenceError && <small>{referenceError}</small>}
      {grid.length > 0 && <label>
        <input type="checkbox" checked={selection.grid} onChange={event => setSelection({ ...selection, grid: event.target.checked })} />
        Grille salariale partagée ({grid.length})
      </label>}
    </fieldset>
  </div>;
}

function CorrectionDialog({ plans, busy, error, onCancel, onConfirm }: {
  plans: SpellingPlan[]; busy: boolean; error: string; onCancel: () => void;
  onConfirm: (corrections: SpellingCorrection[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const [choices, setChoices] = useState(() => plans.map(defaultSelection));
  const multiple = plans.length > 1;
  const active = plans.map((plan, index) => ({ plan, selection: choices[index] }))
    .filter(({ selection }) => selection.contracts || selection.references || selection.grid);
  const contracts = new Set<string>();
  for (const { plan, selection } of active) {
    if (selection.contracts) for (const row of plan.contracts) contracts.add(row.id);
  }
  return <dialog ref={dialog} className={"spelling-dialog" + (multiple ? " spelling-batch" : "")}
    aria-labelledby="spelling-confirm-title" onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
    <h2 id="spelling-confirm-title">{multiple
      ? !active.length ? "Appliquer les corrections ?" : `Appliquer ${active.length} correction${active.length === 1 ? "" : "s"} ?` : "Appliquer la correction ?"}</h2>
    {multiple && contracts.size > 0 && <div className="spelling-total">
      {formatContracts(contracts.size)} · Tous les exercices
    </div>}
    <div className="spelling-choices">
      {plans.map((plan, i) => <CorrectionChoice key={findingKey(plan.finding)} plan={plan}
        multiple={multiple} busy={busy} selection={choices[i]}
        setSelection={next => setChoices(current => current.map((value, j) => i === j ? next : value))} />)}
    </div>
    {error && <div role="alert" className="form-error">{error}</div>}
    <div className="spelling-actions">
      <button type="button" className="btn" autoFocus disabled={busy} onClick={onCancel}>Annuler</button>
      <button type="button" className="btn btn-primary" disabled={busy || !active.length}
        onClick={() => onConfirm(active)}>{busy ? "Application…" : "Confirmer"}</button>
    </div>
  </dialog>;
}

export default function SpellingPage() {
  const { user, can, isLocked } = useAuth();
  const workspaceId = user?.workspaceId ?? "";
  const client = useQueryClient();
  const [plans, setPlans] = useState<SpellingPlan[]>([]);
  const [selected, setSelected] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(0);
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

  const mayApply = (finding: Finding) => !isLocked && ((finding.contracts > 0 && can("contracts.edit")) ||
    (finding.sources.length > 0 && can("settings.manage")));
  const visible = results.filter(mayApply);
  const actions = visible.length > 0;
  const checked = visible.filter(row => selected.has(findingKey(row))).length;
  const selection = (report?.findings ?? []).filter(row => mayApply(row) && selected.has(findingKey(row)));
  useEffect(() => {
    setSelected(new Set());
    setPlans([]);
  }, [workspaceId, user?.id, user?.role]);

  function toggle(rows: Finding[], add: boolean) {
    setSelected(previous => {
      const next = new Set(previous);
      for (const row of rows) {
        if (add) next.add(findingKey(row));
        else next.delete(findingKey(row));
      }
      return next;
    });
  }
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(0), 3500);
    return () => window.clearTimeout(timer);
  }, [saved]);

  async function open(findings: Finding[], source: "row" | "selection") {
    if (!user || busy || !findings.length || !findings.every(mayApply)) return;
    setError("");
    setSaved(0);
    setBusy(true);
    try {
      const previews = await prepareSpelling(user, findings, source);
      if (previews.some(p => p.contracts.length + p.sealed + p.unverified !== p.finding.contracts ||
          (!p.finding.contracts && !p.references.length && !p.grid.length))) {
        await query.refetch();
        throw new Error("Les données ont changé. Rouvrez la sélection.");
      }
      setPlans(previews);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Proposition indisponible.");
    } finally { setBusy(false); }
  }

  async function confirm(corrections: SpellingCorrection[]) {
    if (!user || busy || !corrections.length) return;
    setBusy(true);
    setError("");
    try {
      const available = new Set(report?.findings.filter(mayApply).map(findingKey));
      if (corrections.some(({ plan }) => !available.has(findingKey(plan.finding)))) {
        throw new Error("Une proposition a changé. Rouvrez la sélection.");
      }
      await applySpelling(user, corrections);
      toggle(corrections.map(({ plan }) => plan.finding), false);
      setPlans([]);
      setSaved(corrections.length);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Correction impossible.");
    } finally {
      const keys = ["contracts", "contract", "contract-lists", "nif-lookup", "statistics", "contract-import", "dossiers"];
      if (corrections.some(c => c.selection.references)) keys.push("suggestions");
      if (corrections.some(c => c.selection.grid)) keys.push("salary-grid");
      await Promise.all(keys.map(key => client.invalidateQueries({ queryKey: [key] })));
      setBusy(false);
    }
  }

  return <section className="page-container spelling-page">
    <header className="section-header">
      <div>
        <span className="page-eyebrow">Paramètres</span>
        <h1 className="section-title">Orthographe</h1>
      </div>
      <div className="spelling-header-actions">
        {!selection.length && (saved > 0 ? <span className="spelling-saved" role="status"><Check size={16} aria-hidden />
          {saved === 1 ? "Correction appliquée" : saved + " corrections appliquées"}</span>
          : report && <span className="spelling-total">{formatContracts(report.total)} · Tous les exercices</span>)}
        <a className="btn btn-outline" href="https://contribution-fusion-affectations.ientier04.chatgpt.site/"
          target="_blank" rel="noopener noreferrer">
          Fusion des affectations <ExternalLink size={15} aria-hidden />
        </a>
        {selection.length > 0 && <div className="spelling-selection">
          <button type="button" className="btn" aria-label="Effacer la sélection" disabled={busy}
            onClick={() => setSelected(new Set())}><X size={17} aria-hidden /></button>
          <button type="button" className="btn btn-primary" disabled={busy}
            onClick={() => void open(selection, "selection")}>Appliquer ({selection.length})</button>
        </div>}
      </div>
    </header>
    {plans.length > 0 && !isLocked && plans[0].actorId === user?.id && plans[0].workspaceId === workspaceId &&
      <CorrectionDialog plans={plans} busy={busy} error={error} onConfirm={confirm}
        onCancel={() => { setPlans([]); setError(""); }} />}
    {!plans.length && error && <div className="form-error" role="alert">{error}</div>}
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
            <thead><tr><th><div className="spelling-source">
              {actions && <input type="checkbox" aria-label="Sélectionner les corrections visibles"
                ref={node => { if (node) node.indeterminate = checked > 0 && checked < visible.length; }}
                checked={checked === visible.length} disabled={busy} onChange={event => toggle(visible, event.target.checked)} />}
              Libellé actuel
            </div></th><th>Correction proposée</th><th className="spelling-reason">Type et motif</th>
              {actions && <th className="spelling-action" aria-label="Action" />}</tr></thead>
            <tbody>{results.map(finding => <SpellingRow key={findingKey(finding)} finding={finding}
              checked={selected.has(findingKey(finding)) && mayApply(finding)} onSelect={add => toggle([finding], add)}
              actions={actions} busy={busy} onApply={mayApply(finding) ? () => void open([finding], "row") : undefined} />)}</tbody>
          </table>
        </div> : <div role="status" className="spelling-empty">{search.trim() || kind !== "all"
          ? "Aucun résultat" : report.partial ? "Aucune proposition sur les données disponibles" : "Aucune faute repérée"}</div>}
      </>}
  </section>;
}
