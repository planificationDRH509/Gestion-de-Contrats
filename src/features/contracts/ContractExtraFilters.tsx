import { useMemo } from "react";
import { MultiSelectDropdown } from "../../app/components/MultiSelectDropdown";
import { alertDocuments } from "./contractAlertDocuments";
import {
  alertReasons, categoryKey, reasonLabels, salaryBounds, type ExtraFilters
} from "./contractFilterCriteria";

export function extraFilterChips(filters: ExtraFilters) {
  const chips: { label: string; clear: Partial<ExtraFilters> }[] = [];
  const { gender, comment, alerts, documents, reasons, restrictions, categories, salaryMode, minimum, maximum } = filters;
  const summary = (values: string[], plural: string) => values.length > 1 ? values.length + " " + plural : values[0];
  if (gender) chips.push({ label: gender, clear: { gender: "" } });
  if (comment.trim()) chips.push({ label: "Commentaire · " + comment.trim(), clear: { comment: "" } });
  if (alerts) chips.push({
    label: alerts === "without" ? "Sans alerte" : ["Avec alerte", summary(documents, "pièces"),
      summary(reasons.map(code => reasonLabels[code]), "motifs")].filter(Boolean).join(" · "),
    clear: { alerts: "", documents: [], reasons: [] }
  });
  if (restrictions) chips.push({
    label: restrictions === "without" ? "Sans restriction" : ["Avec restriction", summary(categories, "catégories")].filter(Boolean).join(" · "),
    clear: { restrictions: "", categories: [] }
  });
  if (salaryMode === "outside" || minimum.trim() || maximum.trim()) {
    const amount = salaryMode === "exact" ? minimum : minimum.trim() && maximum.trim()
      ? minimum + " – " + maximum : minimum.trim() ? "≥ " + minimum : "≤ " + maximum;
    chips.push({ label: salaryMode === "outside" ? "Salaire hors grille" : "Salaire " + amount + " HTG",
      clear: { salaryMode: "range", minimum: "", maximum: "" } });
  }
  return chips;
}

type Props = {
  filters: ExtraFilters;
  change: (patch: Partial<ExtraFilters>) => void;
  restrictionRows: { category: string }[];
  restrictionsReady: boolean;
  gridReady: boolean;
};

export function ContractExtraFilters({ filters, change, restrictionRows, restrictionsReady, gridReady }: Props) {
  const { gender, comment, alerts, documents, reasons, restrictions, categories, salaryMode, minimum, maximum } = filters;
  const { invalidMin, invalidMax } = salaryBounds(filters);
  const categoryOptions = useMemo(() => {
    if (restrictions !== "with") return [];
    const names = new Map(restrictionRows.map(row => [categoryKey(row.category), row.category]));
    return [...names.values()].sort((a, b) => a.localeCompare(b, "fr"));
  }, [restrictionRows, restrictions]);

  return <>
    <div className="contract-filter-field contract-filter-salary">
      <label htmlFor="contracts-salary-mode">Salaire (HTG)</label>
      <div className="contract-salary-fields">
        <select id="contracts-salary-mode" value={salaryMode}
          onChange={event => change({ salaryMode: event.target.value as ExtraFilters["salaryMode"], minimum: "", maximum: "" })}>
          <option value="range">Intervalle</option>
          <option value="exact">Montant exact</option>
          <option value="outside" disabled={!gridReady}>Hors grille</option>
        </select>
        {salaryMode !== "outside" && <input inputMode="decimal" value={minimum} aria-invalid={invalidMin}
          aria-label={salaryMode === "exact" ? "Salaire exact" : "Salaire minimum"}
          placeholder={salaryMode === "exact" ? "Montant" : "Min."} onChange={event => change({ minimum: event.target.value })} />}
        {salaryMode === "range" && <input inputMode="decimal" value={maximum} aria-invalid={invalidMax}
          aria-label="Salaire maximum" placeholder="Max." onChange={event => change({ maximum: event.target.value })} />}
      </div>
    </div>
    <label className="contract-filter-field">Commentaire
      <input type="search" value={comment} placeholder="Rechercher…" autoComplete="off"
        onChange={event => change({ comment: event.target.value })} />
    </label>
    <label className="contract-filter-field">Sexe
      <select value={gender} onChange={event => change({ gender: event.target.value as ExtraFilters["gender"] })}>
        <option value="">Tous</option><option>Femme</option><option>Homme</option>
      </select>
    </label>
    <label className="contract-filter-field contract-filter-presence">Alertes
      <select value={alerts} onChange={event => change({ alerts: event.target.value as ExtraFilters["alerts"], documents: [], reasons: [] })}>
        <option value="">Toutes</option><option value="with">Avec alerte</option><option value="without">Sans alerte</option>
      </select>
    </label>
    <label className="contract-filter-field contract-filter-presence">Restrictions
      <select value={restrictions} disabled={!restrictionsReady && !restrictions}
        onChange={event => change({ restrictions: event.target.value as ExtraFilters["restrictions"], categories: [] })}>
        <option value="">Toutes</option><option value="with">Avec restriction</option><option value="without">Sans restriction</option>
      </select>
    </label>
    {alerts === "with" && <div className="contract-filter-pair contract-filter-alerts">
      <MultiSelectDropdown fullWidth label="Pièce" options={alertDocuments.map(doc => doc.name)}
        selectedValues={documents} placeholder="Toutes les pièces" onChange={values => {
          const available = alertReasons(values);
          change({ documents: values, reasons: reasons.filter(code => available.includes(code)) });
        }} />
      <MultiSelectDropdown fullWidth label="Motif" options={alertReasons(documents)}
        selectedValues={reasons} getOptionLabel={code => reasonLabels[code]} allOptionsLabel="Tous"
        placeholder="Tous les motifs" onChange={values => change({ reasons: values })} />
    </div>}
    {restrictions === "with" && <div className="contract-filter-categories">
      <MultiSelectDropdown fullWidth searchable label="Catégorie de restriction" options={categoryOptions}
        selectedValues={categories} placeholder="Toutes les catégories" onChange={values => change({ categories: values })} />
    </div>}
  </>;
}
