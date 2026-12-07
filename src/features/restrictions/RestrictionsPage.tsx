import { useMemo, useState } from "react";
import { useAuth } from "../auth/auth";
import { MAX_IMPORT_ROWS, parsePastedContractTable } from "../contracts/contractImport";
import { ListDialog, ListIcon } from "../lists/ListDialog";
import { normalizeListSearch } from "../lists/listModel";
import { useRestrictions } from "./RestrictionRegistry";
import { inferRestrictionColumns, mapRestrictionRows, restrictionImportFields, reviewRestrictions,
  type RestrictionColumn, type RestrictionEntry, type RestrictionField } from "./restrictionImport";
import { queueRestrictions } from "./restrictionStore";
import "../lists/lists.css";
import "./restrictions.css";

export function RestrictionsPage() {
  const { can, user } = useAuth();
  const registry = useRestrictions();
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const rows = useMemo(() => {
    const term = normalizeListSearch(search.trim());
    return registry.rows.filter(row => normalizeListSearch([row.nif, row.nif.replace(/-/g, ""), row.lastName, row.firstName, row.category].join(" ")).includes(term))
      .sort((a, b) => a.lastName.localeCompare(b.lastName, "fr") || a.firstName.localeCompare(b.firstName, "fr") || a.category.localeCompare(b.category, "fr"));
  }, [registry.rows, search]);
  return <section className="page-container lists-hub restriction-page">
    <header className="lists-page-heading">
      <h1>Liste de restriction</h1>
      {can("contracts.import") && <button type="button" className="btn btn-primary" onClick={() => { setMessage(""); setImporting(true); }}>
        <ListIcon name="content_paste" />Importer depuis Excel
      </button>}
    </header>
    <label className="lists-search"><ListIcon name="search" /><input type="search" aria-label="Rechercher dans la liste de restriction"
      placeholder="NIF, nom, prénom ou catégorie" value={search} onChange={event => setSearch(event.target.value)} /></label>
    {registry.error && <div className="lists-error" role="alert">{registry.error} <button onClick={registry.refresh}>Réessayer</button></div>}
    {message && <div role="status">{message}</div>}
    {registry.pending > 0 && <div role="status">Import en attente de synchronisation.</div>}
    {rows.length ? <RestrictionTable key={search} rows={rows} /> : <p className="lists-empty" role="status">{
      search.trim() && registry.rows.length ? "Aucun résultat." : registry.downloaded ? "Aucune restriction." :
      registry.unavailable ? "Liste de restriction indisponible sur cet appareil." : "Chargement de la liste…"
    }</p>}
    {importing && user && can("contracts.import") && <ImportDialog existing={registry.rows} onClose={() => setImporting(false)}
      onSave={async additions => {
        await queueRestrictions(user.id, additions);
        registry.refresh();
        setMessage(`${additions.length} ligne${additions.length > 1 ? "s ajoutées" : " ajoutée"}.`);
        setImporting(false);
      }} />}
  </section>;
}

function ImportDialog({ existing, onClose, onSave }: {
  existing: RestrictionEntry[]; onClose: () => void; onSave: (rows: RestrictionEntry[]) => Promise<void>;
}) {
  const [source, setSource] = useState("");
  const [category, setCategory] = useState("");
  const categories = useMemo(() => [...new Set(["Nomination en cours", "Bannissement", ...existing.map(row => row.category)])]
    .sort((a, b) => a.localeCompare(b, "fr")), [existing]);
  const [columns, setColumns] = useState<RestrictionColumn[]>([]);
  const [edits, setEdits] = useState<Record<number, Partial<Record<RestrictionField, string>>>>({});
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
      <label className="form-label">Catégorie du lot
        <input className="input" list="restriction-categories" required value={category} onChange={event => setCategory(event.target.value)} />
      </label>
      <datalist id="restriction-categories">{categories.map(value => <option key={value} value={value} />)}</datalist>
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

function RestrictionTable({ rows, issues, onEdit }: {
  rows: RestrictionEntry[]; issues?: string[]; onEdit?: (index: number, field: RestrictionField, value: string) => void;
}) {
  const [page, setPage] = useState(0);
  const pageSize = 50;
  const pages = Math.ceil(rows.length / pageSize);
  const current = Math.min(page, pages - 1);
  const start = current * pageSize;
  return <div>
    <div className="restriction-scroll">
      <table className="lists-members-table"><thead><tr>
        {restrictionImportFields.map(field => <th key={field.id} scope="col">{field.label}</th>)}
        <th scope="col">{onEdit ? "État" : "Catégorie"}</th>
      </tr></thead><tbody>{rows.slice(start, start + pageSize).map((row, i) => <tr key={start + i}>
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
