import { useClearSessionGroup, useSessionState } from "../../lib/navigationState";
import { useId, useMemo, useState } from "react";
import { useAuth } from "../auth/auth";
import { MAX_IMPORT_ROWS, normalizeNif, parsePastedContractTable } from "../contracts/contractImport";
import { ListDialog, ListIcon } from "../lists/ListDialog";
import { normalizeListSearch } from "../lists/listModel";
import { useRestrictions } from "./RestrictionRegistry";
import { inferRestrictionColumns, mapRestrictionRows, restrictionImportFields, reviewRestrictions,
  restrictionKey, restrictionPatchError, sameRestriction, type RestrictionPatch, type RestrictionColumn, type RestrictionEntry, type RestrictionField } from "./restrictionImport";
import { dismissRestrictionNotice, queueRestrictionChanges, queueRestrictions } from "./restrictionStore";
import "../lists/lists.css";
import "./restrictions.css";

type Action = "edit" | "category" | "delete";
type Selection = { keys: Set<string>; toggle: (rows: RestrictionEntry[], checked: boolean) => void };

export function RestrictionsPage() {
  const { can, user } = useAuth();
  const registry = useRestrictions();
  const [importing, setImporting] = useSessionState("RestrictionsPage.importing", false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useSessionState("RestrictionsPage.search", "");
  const clearImport = useClearSessionGroup("restrictionImport.");
  const closeImport = () => { clearImport(); setImporting(false); };
  const resetPage = useClearSessionGroup("RestrictionsPage.page");
  const [keys, saveKeys] = useSessionState<string[]>("RestrictionsPage.keys", []);
  const selectedKeys = new Set(keys);
  function setSelectedKeys(action: React.SetStateAction<Set<string>>) {
    saveKeys(previous => Array.from(typeof action === "function" ? action(new Set(previous)) : action));
  }
  const [action, setAction] = useState<{ type: Action; rows: RestrictionEntry[] } | null>(null);
  const admin = user?.role === "admin";
  const rows = useMemo(() => {
    const term = normalizeListSearch(search.trim());
    return registry.rows.filter(row => normalizeListSearch([row.nif, row.nif.replace(/-/g, ""), row.lastName, row.firstName, row.category].join(" ")).includes(term))
      .sort((a, b) => a.lastName.localeCompare(b.lastName, "fr") || a.firstName.localeCompare(b.firstName, "fr") || a.category.localeCompare(b.category, "fr"));
  }, [registry.rows, search]);
  const selected = rows.filter(row => selectedKeys.has(restrictionKey(row)));
  const select: Selection = { keys: selectedKeys, toggle: (entries, checked) => setSelectedKeys(previous => {
    const next = new Set(previous);
    for (const row of entries) {
      if (checked) next.add(restrictionKey(row));
      else next.delete(restrictionKey(row));
    }
    return next;
  }) };
  return <section className="page-container lists-hub restriction-page">
    <header className="section-header lists-page-heading">
      <h1 className="section-title">Liste de restriction</h1>
      {can("contracts.import") && <button type="button" className="btn btn-primary" onClick={() => { setMessage(""); setImporting(true); }}>
        <ListIcon name="content_paste" />Importer depuis Excel
      </button>}
    </header>
    <label className="lists-search"><ListIcon name="search" /><input type="search" aria-label="Rechercher dans la liste de restriction"
      placeholder="NIF, nom, prénom ou catégorie" value={search} onChange={event => { resetPage(); setSearch(event.target.value); setSelectedKeys(new Set()); }} /></label>
    {registry.error && <div className="lists-error" role="alert">{registry.error} <button onClick={registry.refresh}>Réessayer</button></div>}
    {registry.notice && user && <div className="lists-error" role="alert">{registry.notice} <button type="button" onClick={() => void dismissRestrictionNotice(user.id)}>Fermer</button></div>}
    {message && !registry.notice && <div role="status">{message}</div>}
    {registry.pending > 0 && <div role="status">Synchronisation en attente.</div>}
    {admin && selected.length > 0 && <div className="restriction-actions" role="group" aria-label="Actions sur la sélection">
      <strong>{selected.length} {selected.length === 1 ? "entrée sélectionnée" : "entrées sélectionnées"}</strong>
      {selected.length === 1 && <button className="btn btn-outline" onClick={() => setAction({ type: "edit", rows: selected })}>Modifier</button>}
      <button className="btn btn-outline" onClick={() => setAction({ type: "category", rows: selected })}>Changer de catégorie</button>
      <button className="btn btn-outline" onClick={() => setAction({ type: "delete", rows: selected })}>Supprimer</button>
      <button className="lists-icon-button" aria-label="Annuler la sélection" onClick={() => setSelectedKeys(new Set())}><ListIcon name="close" /></button>
    </div>}
    {rows.length ? <RestrictionTable key={search} rows={rows} selection={admin ? select : undefined} /> : <p className="lists-empty" role="status">{
      search.trim() && registry.rows.length ? "Aucun résultat." : registry.downloaded ? "Aucune restriction." :
      registry.unavailable ? "Liste de restriction indisponible sur cet appareil." : "Chargement de la liste…"
    }</p>}
    {action && admin && <ActionDialog type={action.type} entries={action.rows} existing={registry.rows} onClose={() => setAction(null)}
      onSave={async patches => {
        await queueRestrictionChanges(user.id, patches);
        registry.refresh();
        setSelectedKeys(new Set());
        setMessage("");
        setAction(null);
      }} />}
    {importing && user && can("contracts.import") && <ImportDialog existing={registry.rows} onClose={closeImport}
      onSave={async additions => {
        await queueRestrictions(user.id, additions);
        registry.refresh();
        setMessage(`${additions.length} ligne${additions.length > 1 ? "s ajoutées" : " ajoutée"}.`);
        closeImport();
      }} />}
  </section>;
}

function CategoryField({ label, value, onChange, existing }: {
  label: string; value: string; onChange: (value: string) => void; existing: RestrictionEntry[];
}) {
  const id = useId();
  const categories = useMemo(() => [...new Set(["Nomination en cours", "Bannissement", ...existing.map(row => row.category)])]
    .sort((a, b) => a.localeCompare(b, "fr")), [existing]);
  return <label className="form-label">{label}
    <input className="input" list={id} required value={value} onChange={event => onChange(event.target.value)} />
    <datalist id={id}>{categories.map(option => <option key={option} value={option} />)}</datalist>
  </label>;
}

function ActionDialog({ type, entries, existing, onClose, onSave }: {
  type: Action; entries: RestrictionEntry[]; existing: RestrictionEntry[]; onClose: () => void; onSave: (patches: RestrictionPatch[]) => Promise<void>;
}) {
  const [form, setForm] = useState({ ...entries[0], category: type === "category" ? "" : entries[0].category });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const entryMap = useMemo(() => new Map(existing.map(row => [restrictionKey(row), row])), [existing]);
  const category = form.category.trim().normalize("NFC");
  const edited = { nif: normalizeNif(form.nif) ?? "", lastName: form.lastName.trim(), firstName: form.firstName.trim(), category };
  const patches = entries.map(before => ({ before, after: type === "delete" ? null : type === "edit" ? edited : { ...before, category } }));
  const valid = type === "delete" || (!!category && (type !== "edit" || !!(edited.nif && edited.lastName && edited.firstName)));
  const conflict = valid ? restrictionPatchError(entryMap, patches) : "";
  const changes = patches.filter(({ before, after }) => !after || !sameRestriction(before, after));
  const canSave = valid && !conflict && changes.length > 0 && !busy;
  const count = entries.length;
  const title = type === "delete" ? `Supprimer ${count === 1 ? "cette entrée" : `ces ${count} entrées`} ?` :
    type === "edit" ? "Modifier l’entrée" : "Changer de catégorie";
  return <ListDialog title={title} busy={busy} onClose={onClose}>
    <form onSubmit={async event => {
      event.preventDefault();
      if (!canSave) return;
      setBusy(true);
      try { await onSave(changes); } catch { setError("Impossible d’enregistrer l’action sur cet appareil."); setBusy(false); }
    }}>
      <fieldset disabled={busy} className="lists-dialog-body restriction-source">
        {count === 1 && type !== "edit" && <strong>{entries[0].nif} · {entries[0].lastName} {entries[0].firstName} · {entries[0].category}</strong>}
        {count > 1 && type === "category" && <strong>{count} entrées sélectionnées</strong>}
        {type === "edit" && restrictionImportFields.map(field => <label className="form-label" key={field.id}>{field.label}
          <input className="input" required value={form[field.id]} onChange={event => setForm({ ...form, [field.id]: event.target.value })} />
        </label>)}
        {type === "edit" && form.nif && !edited.nif && <p className="form-error">NIF invalide (10 chiffres requis).</p>}
        {type !== "delete" && <CategoryField label="Catégorie" value={form.category} onChange={value => setForm({ ...form, category: value })} existing={existing} />}
        {(error || conflict) && <p className="form-error" role="alert">{error || conflict}</p>}
      </fieldset>
      <footer className="lists-dialog-footer">
        <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>Annuler</button>
        <button type="submit" className="btn btn-primary" disabled={!canSave}>{type === "delete" ? "Supprimer" : "Enregistrer"}</button>
      </footer>
    </form>
  </ListDialog>;
}

function ImportDialog({ existing, onClose, onSave }: {
  existing: RestrictionEntry[]; onClose: () => void; onSave: (rows: RestrictionEntry[]) => Promise<void>;
}) {
  const [source, setSource] = useSessionState("restrictionImport.source", "");
  const [category, setCategory] = useSessionState("restrictionImport.category", "");
  const [columns, setColumns] = useSessionState<RestrictionColumn[]>("restrictionImport.columns", []);
  const [edits, setEdits] = useSessionState<Record<number, Partial<Record<RestrictionField, string>>>>("restrictionImport.edits", {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const table = useMemo(() => parsePastedContractTable(source), [source]);
  const overflow = table.rows.length > MAX_IMPORT_ROWS;
  const missing = restrictionImportFields.filter(field => !columns.includes(field.id));
  const repeated = restrictionImportFields.filter(field => columns.indexOf(field.id) !== columns.lastIndexOf(field.id));
  const ready = table.rows.length > 0 && !overflow && !missing.length && !repeated.length;
  const rows = useMemo(() => ready ? mapRestrictionRows(table.rows, columns, category).map((row, index) => ({ ...row, ...edits[index] })) : [],
    [ready, table, columns, category, edits]);
  const review = useMemo(() => reviewRestrictions(rows, existing), [rows, existing]);
  const canSave = ready && Boolean(category.trim()) && !review.invalid && review.additions.length > 0 && !busy;
  async function save() {
    if (!canSave) return;
    setBusy(true); setError("");
    try { await onSave(review.additions); }
    catch { setError("Impossible d’enregistrer les lignes sur cet appareil."); setBusy(false); }
  }
  return <ListDialog title="Importer depuis Excel" busy={busy} wide onClose={onClose}>
    <fieldset className="lists-dialog-body restriction-source" disabled={busy}>
      <CategoryField label="Catégorie du lot" value={category} onChange={setCategory} existing={existing} />
      <label className="form-label">Source Excel
        <textarea data-autofocus className="textarea" rows={4} value={source} placeholder="Collez les lignes copiées depuis Excel"
          onChange={event => {
            const value = event.target.value;
            setSource(value); setColumns(inferRestrictionColumns(parsePastedContractTable(value).headers)); setEdits({}); setError("");
          }} />
      </label>
      {table.headers.length > 0 && <div className="restriction-columns">{table.headers.map((header, index) =>
        <label key={index} className="form-label">{header}
          <select className="select" value={columns[index] ?? "ignore"} aria-label={`Associer la colonne ${header}`}
            onChange={event => { setColumns(columns.map((field, i) => i === index ? event.target.value as RestrictionColumn : field)); setEdits({}); }}>
            <option value="ignore">Ignorer</option>
            {restrictionImportFields.map(field => <option key={field.id} value={field.id}>{field.label}</option>)}
          </select>
        </label>)}</div>}
      {table.headers.length > 0 && missing.length > 0 && <p className="form-error">Colonnes manquantes · {missing.map(field => field.label).join(", ")}</p>}
      {repeated.length > 0 && <p className="form-error">Colonnes associées plusieurs fois · {repeated.map(field => field.label).join(", ")}</p>}
      {overflow && <p className="form-error">Limite de {MAX_IMPORT_ROWS} lignes par import.</p>}
      {rows.length > 0 && <RestrictionTable rows={rows} issues={review.issues} onEdit={(index, field, value) =>
        setEdits(current => ({ ...current, [index]: { ...current[index], [field]: value } }))} />}
      {error && <p className="form-error" role="alert">{error}</p>}
    </fieldset>
    <footer className="lists-dialog-footer">
      <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>Annuler</button>
      <button type="button" className="btn btn-primary" onClick={save} disabled={!canSave}>{busy ? "Enregistrement…" :
        `Importer ${review.additions.length} ligne${review.additions.length > 1 ? "s" : ""}`}</button>
    </footer>
  </ListDialog>;
}

function RestrictionTable({ rows, issues, onEdit, selection }: {
  selection?: Selection;
  rows: RestrictionEntry[]; issues?: string[]; onEdit?: (index: number, field: RestrictionField, value: string) => void;
}) {
  const [page, setPage] = useSessionState(onEdit ? "restrictionImport.page" : "RestrictionsPage.page", 0);
  const pageSize = 50;
  const pages = Math.ceil(rows.length / pageSize);
  const current = Math.min(page, pages - 1);
  const start = current * pageSize;
  const selectedCount = selection ? rows.filter(row => selection.keys.has(restrictionKey(row))).length : 0;
  return <div>
    <div className="restriction-scroll">
      <table className="lists-members-table"><thead><tr>
        {selection && <th scope="col"><input type="checkbox" aria-label="Sélectionner tous les résultats" checked={selectedCount === rows.length}
          ref={input => { if (input) input.indeterminate = selectedCount > 0 && selectedCount < rows.length; }}
          onChange={event => selection.toggle(rows, event.target.checked)} /></th>}
        {restrictionImportFields.map(field => <th key={field.id} scope="col">{field.label}</th>)}
        <th scope="col">{onEdit ? "État" : "Catégorie"}</th>
      </tr></thead><tbody>{rows.slice(start, start + pageSize).map((row, i) => <tr key={onEdit ? start + i : restrictionKey(row)} className={selection?.keys.has(restrictionKey(row)) ? "is-selected" : undefined}>
        {selection && <td><input type="checkbox" aria-label={`Sélectionner ${row.nif} · ${row.category}`} checked={selection.keys.has(restrictionKey(row))}
          onChange={event => selection.toggle([row], event.target.checked)} /></td>}
        {restrictionImportFields.map(field => <td key={field.id}>{onEdit ?
          <input className="input" aria-label={`${field.label}, ligne ${start + i + 2}`} value={row[field.id]}
            onChange={event => onEdit(start + i, field.id, event.target.value)} /> : row[field.id]}</td>)}
        <td>{onEdit ? issues?.[start + i] || "Prête" : row.category}</td>
      </tr>)}</tbody></table>
    </div>
    {pages > 1 && <nav className="pagination" aria-label="Pages de la liste de restriction">
      <span>Page {current + 1} / {pages}</span>
      <button className="btn btn-outline" type="button" disabled={!current} onClick={() => setPage(current - 1)}>Précédent</button>
      <button className="btn btn-outline" type="button" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>Suivant</button>
    </nav>}
  </div>;
}
