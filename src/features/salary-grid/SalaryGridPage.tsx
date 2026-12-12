import { useSessionState } from "../../lib/navigationState";
import { AnimatedCount, ResultRows } from "../../app/ui/resultMotion";
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/auth';
import { useSalaryGrid } from './salaryGridApi';
import { CONTRACT_DRAFTS_2026, type ContractDraftId2026 } from '../../lib/contractDrafts2026';
import { normalizeTitle, salaryDraftId, salaryEntryGrade, type SalaryGridEntry, type SalaryLevel } from './salaryGrid';
import './salaryGrid.css';

type SalaryGroup = {
  masculine: string;
  feminine: string;
  category: string;
  jobType: string;
  rows: { entry: SalaryGridEntry; level?: SalaryLevel }[];
};

function salaryGroups(entries: SalaryGridEntry[], category: string, search: string) {
  const groups = new Map<string, SalaryGroup>();
  const query = normalizeTitle(search);
  for (const entry of entries) {
    if (category && entry.category !== category) continue;
    const grade = salaryEntryGrade(entry);
    const titles = [entry.masculine, entry.feminine, ...entry.aliases];
    if (query && !titles.some(title => normalizeTitle(title).includes(query))) continue;
    const masculine = grade?.masculine ?? entry.masculine;
    const feminine = grade?.feminine ?? entry.feminine;
    const key = grade
      ? JSON.stringify([entry.category, entry.jobType, normalizeTitle(masculine), normalizeTitle(feminine)])
      : entry.id;
    const group: SalaryGroup = groups.get(key) ?? { masculine, feminine, category: entry.category, jobType: entry.jobType, rows: [] };
    group.rows.push({ entry, level: grade?.level });
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.rows.sort((a, b) => (a.level ?? '').localeCompare(b.level ?? '', 'fr'));
  }
  return [...groups.values()].sort((a, b) => a.category.localeCompare(b.category, 'fr') || a.masculine.localeCompare(b.masculine, 'fr'));
}

export function SalaryGridPage() {
  const { can } = useAuth();
  const { entries, isLoading, error, save, saving, remove, deleting, refetch } = useSalaryGrid();
  const [search, setSearch] = useSessionState("SalaryGridPage.search", '');
  const [category, setCategory] = useSessionState("SalaryGridPage.category", '');
  const [editing, setEditing] = useSessionState<SalaryGridEntry | null>("SalaryGridPage.editing", null);
  const [removing, setRemoving] = useState<SalaryGridEntry | null>(null);
  const [amounts, setAmounts] = useSessionState("SalaryGridPage.amounts", '');
  const [failure, setFailure] = useState('');
  const categories = [...new Set(entries.map(e => e.category))].sort((a,b) => a.localeCompare(b,'fr'));
  const groups = useMemo(() => salaryGroups(entries, category, search), [entries, category, search]);
  const canManage = can('settings.manage');
  function edit(entry: SalaryGridEntry) { setEditing({...entry}); setAmounts(entry.salaries.join('; ')); setFailure(''); }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    try {
      const previous = entries.find(entry => entry.id === editing.id);
      const aliases = [...new Set([...editing.aliases, ...(previous && (previous.masculine !== editing.masculine || previous.feminine !== editing.feminine) ? [previous.masculine, previous.feminine] : [])])].filter(Boolean);
      const entry = {...editing, aliases, salaries: amounts.split(';').map(v => Number(v.trim().replace(/\s/g,'').replace(',','.')))};
      if (!salaryEntryGrade(entry) && entry.showLevelInContract) entry.showLevelInContract = false;
      await save({...entry, draftId: salaryDraftId(entry)});
      setEditing(null);
    } catch (e) { setFailure(e instanceof Error ? e.message : (e as {message?:string}).message ?? 'Enregistrement impossible.'); }
  }
  async function deleteTitle() {
    if (!removing || deleting) return;
    setFailure('');
    try {
      await remove(removing);
      setRemoving(null);
    } catch (e) { setFailure(e instanceof Error ? e.message : 'Suppression impossible.'); }
  }
  return <section className="page-container salary-grid-page">
    <div className="section-header salary-grid-heading"><h1 className="section-title">Grille Salariale</h1>{can('settings.manage') && <button className="btn btn-primary" onClick={() => edit({id:crypto.randomUUID(), masculine:'',feminine:'',category:'Personnel administratif',jobType:'Technique',salaries:[],aliases:[],source:'',sourceRows:[],notes:'',active:true,version:0})}>Ajouter un titre</button>}</div>
    <div className="salary-grid-toolbar">
      <input className="input" aria-label="Rechercher un titre" placeholder="Rechercher un titre" value={search} onChange={e => setSearch(e.target.value)} />
      <select className="input" aria-label="Type de personnel" value={category} onChange={e => setCategory(e.target.value)}><option value="">Tous les types</option>{categories.map(c => <option key={c}>{c}</option>)}</select>
      <span><AnimatedCount value={groups.length} /> {groups.length === 1 ? "titre" : "titres"}</span>
    </div>
    {isLoading && <p role="status">Chargement…</p>}
    {error && <div role="alert">Grille indisponible. <button className="btn" onClick={() => void refetch()}>Réessayer</button></div>}
    <div className="salary-grid-table"><table><thead><tr><th>Titre</th><th className="salary-grid-level-cell">Niveau</th><th>Salaires (HTG)</th><th>Type de personnel</th><th>Type de poste</th><th>Modèle de contrat</th><th>Statut</th>{canManage && <th className="catalog-actions-cell" aria-label="Actions" />}</tr></thead><ResultRows as="tbody" empty={!isLoading && <tr><td colSpan={canManage ? 8 : 7}>Aucun titre</td></tr>}>
      {groups.flatMap(group => {
        const span = group.rows.length;
        const firstEntry = group.rows[0].entry;
        const sameDraft = group.rows.every(({entry}) => salaryDraftId(entry) === salaryDraftId(firstEntry));
        const sameStatus = group.rows.every(({entry}) => entry.active === firstEntry.active);
        return group.rows.map(({entry, level}, index) =>
          <tr key={entry.id} className={index === 0 ? 'salary-grid-group-start' : undefined} data-inactive={!entry.active || undefined}>
            {index === 0 && <td rowSpan={span} className="salary-grid-title">
              <strong>{group.masculine}</strong>
              {group.feminine !== group.masculine && <span>{group.feminine}</span>}
            </td>}
            <td className="salary-grid-level-cell">{level ? <span className="salary-grid-level">{level}</span> : '—'}</td>
            <td className="salary-grid-money">{entry.salaries.map(s => s.toLocaleString('fr-HT')).join(' / ')}</td>
            {index === 0 && <><td rowSpan={span}>{group.category}</td><td rowSpan={span}>{group.jobType}</td></>}
            {(!sameDraft || index === 0) && <td rowSpan={sameDraft ? span : 1}>{CONTRACT_DRAFTS_2026.find(draft => draft.id === salaryDraftId(entry))?.name}</td>}
            {(!sameStatus || index === 0) && <td rowSpan={sameStatus ? span : 1}>{entry.active ? 'Actif' : 'À valider / inactif'}</td>}
            {canManage && <td className="catalog-actions-cell"><div className="catalog-row-actions">
              <button className="btn" aria-label={`Modifier ${entry.masculine}`} onClick={() => edit(entry)}><span className="material-symbols-rounded" aria-hidden="true">edit</span><span>Modifier</span></button>
              <button type="button" className="btn salary-grid-delete" aria-label={`Supprimer ${entry.masculine}`} title="Supprimer le titre" onClick={() => { setRemoving(entry); setFailure(''); }}><span className="material-symbols-rounded" aria-hidden="true">delete</span></button>
            </div></td>}
          </tr>
        );
      })}
    </ResultRows></table></div>
    {removing && <DeleteTitleDialog entry={removing} pending={deleting} failure={failure} onCancel={() => setRemoving(null)} onConfirm={() => void deleteTitle()} />}
    {canManage && editing && <div className="salary-grid-overlay"><form className="salary-grid-editor" role="dialog" aria-modal="true" aria-labelledby="salary-grid-edit-title" onSubmit={submit} onKeyDown={event => { if(event.key==='Escape' && !saving) setEditing(null); }}>
      <h2 id="salary-grid-edit-title">{editing.version ? 'Modifier le titre' : 'Ajouter un titre'}</h2>
      <label>Titre masculin<input autoFocus required className="input" value={editing.masculine} onChange={e => setEditing({...editing,masculine:e.target.value})} /></label>
      <label>Titre féminin<input required className="input" value={editing.feminine} onChange={e => setEditing({...editing,feminine:e.target.value})} /></label>
      {salaryEntryGrade(editing) && <label className="salary-grid-active"><input type="checkbox" checked={Boolean(editing.showLevelInContract)} onChange={e => setEditing({...editing,showLevelInContract:e.target.checked})} />Afficher le niveau dans le contrat</label>}
      <label>Type de personnel<input required className="input" list="salary-categories" value={editing.category} onChange={e => setEditing({...editing,category:e.target.value})} /></label>
      <datalist id="salary-categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
      <label>Type de poste<select className="input" value={editing.jobType} onChange={e => setEditing({...editing,jobType:e.target.value})}><option value="Universitaire">Universitaire</option><option value="Technique">Technique</option></select></label>
      <label>Modèle de contrat<select className="input" value={salaryDraftId(editing)} onChange={e => setEditing({...editing, draftId: e.target.value as ContractDraftId2026})}>
        {CONTRACT_DRAFTS_2026.map(draft => <option key={draft.id} value={draft.id}>{draft.name}</option>)}
      </select></label>
      <label>Salaires autorisés (HTG)<input required className="input" placeholder="37200; 41700" value={amounts} onChange={e => setAmounts(e.target.value)} /></label>
      <label>Autres écritures<textarea className="input" value={editing.aliases.join('\n')} onChange={e => setEditing({...editing,aliases:e.target.value.split('\n')})} /></label>
      <label>Source<input className="input" value={editing.source} onChange={e => setEditing({...editing,source:e.target.value})} /></label>
      <label>Observations<textarea className="input" value={editing.notes} onChange={e => setEditing({...editing,notes:e.target.value})} /></label>
      <label className="salary-grid-active"><input type="checkbox" checked={editing.active} onChange={e => setEditing({...editing,active:e.target.checked})} />Actif</label>
      {failure && <p role="alert" className="form-error">{failure}</p>}
      <div className="salary-grid-actions"><button type="button" className="btn" disabled={saving} onClick={() => setEditing(null)}>Annuler</button><button className="btn btn-primary" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button></div>
    </form></div>}
  </section>;
}

function DeleteTitleDialog({ entry, pending, failure, onCancel, onConfirm }: {
  entry: SalaryGridEntry; pending: boolean; failure: string; onCancel: () => void; onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="salary-grid-delete-dialog" aria-labelledby="salary-grid-delete-title"
    onCancel={event => { event.preventDefault(); if (!pending) onCancel(); }}>
    <h2 id="salary-grid-delete-title">Supprimer le titre ?</h2>
    <p>{entry.masculine} / {entry.feminine}</p>
    {failure && <p role="alert" className="form-error">{failure}</p>}
    <div className="salary-grid-actions">
      <button type="button" className="btn" autoFocus disabled={pending} onClick={onCancel}>Annuler</button>
      <button type="button" className="btn salary-grid-delete" disabled={pending} onClick={onConfirm}>{pending ? 'Suppression…' : 'Supprimer'}</button>
    </div>
  </dialog>;
}
