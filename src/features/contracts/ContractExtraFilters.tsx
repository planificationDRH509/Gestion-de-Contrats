import { useMemo, useState } from "react";
import { Banknote, Bell, Ban, Building2, Check, CircleAlert, FileText, Folder, MessageSquareText, Search, VenusAndMars, type LucideIcon } from "lucide-react";
import type { ContractListParams, Dossier } from "../../data/types";
import { DossierChoice, useDossierChoices } from "../dossiers/DossierSelectOptions";
import { ContractFilterBar, type FilterItem } from "./ContractFilterBar";
import type { SalaryGridEntry } from "../salary-grid/salaryGrid";
import { ContractSalaryFilter } from "./ContractSalaryFilter";
import { MultiSelectOptions, type MultiSelectOptionsProps } from "../../app/components/MultiSelectDropdown";
import { alertDocuments } from "./contractAlertDocuments";
import {
  alertReasons, categoryKey, reasonLabels, type ExtraFilters
} from "./contractFilterCriteria";

const anomalyLabels = {
  any: "Toutes les anomalies",
  salary: "Salaires hors grille",
  spelling: "Fautes d’orthographe"
};

export function extraFilterChips(filters: ExtraFilters) {
  const chips: { label: string; clear: Partial<ExtraFilters> }[] = [];
  const { gender, comment, alerts, documents, reasons, restrictions, categories, salaryMode, minimum, maximum } = filters;
  const summary = (values: string[], plural: string) => values.length > 1 ? values.length + " " + plural : values[0];
  if (gender) chips.push({ label: gender, clear: { gender: "" } });
  if (filters.anomaly) chips.push({ label: anomalyLabels[filters.anomaly], clear: { anomaly: "" } });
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

export function multiFilter(icon: LucideIcon, props: MultiSelectOptionsProps, disabled = false): FilterItem {
  const { label, selectedValues, getOptionLabel, onChange } = props;
  return {
    label, icon, disabled,
    value: selectedValues.map(value => getOptionLabel?.(value) ?? value).join(", "),
    clear: () => onChange([]),
    render: () => <MultiSelectOptions {...props} />
  };
}

export type DossierFilter = { mode: "" | "with" | "without"; ids: string[] };
export const allDossiers: DossierFilter = { mode: "", ids: [] };

type DossierOptionsProps = {
  dossiers: Dossier[];
  filter: DossierFilter;
  onChange: (filter: DossierFilter) => void;
};

type Props = {
  filters: ExtraFilters;
  change: (patch: Partial<ExtraFilters>) => void;
  restrictionRows: { category: string }[];
  restrictionsReady: boolean;
  contract: FilterItem[];
  assignment: FilterItem[];
  folders: DossierOptionsProps & { summary: string };
  grid?: SalaryGridEntry[];
  yearParams: ContractListParams;
};

function Presence({ value, onChange, all = "Toutes" }: {
  value: ExtraFilters["alerts"];
  all?: string;
  onChange: (value: ExtraFilters["alerts"]) => void;
}) {
  return <div className="filter-segments">
    {(["", "with", "without"] as const).map((option, index) =>
      <button key={option} type="button" aria-pressed={value === option} onClick={() => {
        if (option !== value) onChange(option);
      }}>{[all, "Avec", "Sans"][index]}</button>)}
  </div>;
}

function DossierOptions({ dossiers, filter, onChange }: DossierOptionsProps) {
  const groups = useDossierChoices(dossiers);
  const choices = useMemo(() => new Map(groups.flatMap(group =>
    group.items.map(item => [item.dossier.id, item] as const)
  )), [groups]);
  return <>
    <Presence value={filter.mode} all="Tous" onChange={mode => onChange({ mode, ids: [] })} />
    {filter.mode !== "without" && <MultiSelectOptions searchable compactActions label="Dossiers"
      options={[...choices.keys()]} getOptionLabel={id => choices.get(id)?.path ?? id}
      renderOption={id => <DossierChoice {...choices.get(id)!} />}
      selectedValues={filter.ids} onChange={ids => onChange({ mode: ids.length ? "with" : "", ids })} />}
  </>;
}

function AlertOptions({ filters, change }: Pick<Props, "filters" | "change">) {
  const [tab, setTab] = useState<"Pièces" | "Motifs">("Pièces");
  const { alerts, documents, reasons } = filters;
  return <>
    <Presence value={alerts} onChange={value => {
      setTab("Pièces");
      change({ alerts: value, documents: [], reasons: [] });
    }} />
    {alerts === "with" && <>
      <div className="filter-tabs">
        {(["Pièces", "Motifs"] as const).map(name => {
          const count = name === "Pièces" ? documents.length : reasons.length;
          return <button key={name} type="button" aria-label={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
            {name}{count > 0 && <span>{count}</span>}
          </button>;
        })}
      </div>
      {tab === "Pièces" ? <MultiSelectOptions key="pieces" compactActions searchable={false}
        label="Pièce" options={alertDocuments.map(doc => doc.name)} selectedValues={documents}
        onChange={values => {
          const available = alertReasons(values);
          change({ documents: values, reasons: reasons.filter(code => available.includes(code)) });
        }} /> : <MultiSelectOptions key="motifs" compactActions label="Motif" options={alertReasons(documents)}
          selectedValues={reasons} getOptionLabel={code => reasonLabels[code]} onChange={values => change({ reasons: values })} />}
    </>}
  </>;
}

function RestrictionOptions({ filters, change, restrictionRows }: Pick<Props, "filters" | "change" | "restrictionRows">) {
  const categories = useMemo(() => {
    const names = new Map(restrictionRows.map(row => [categoryKey(row.category), row.category]));
    return [...names.values()].sort((a, b) => a.localeCompare(b, "fr"));
  }, [restrictionRows]);
  return <>
    <Presence value={filters.restrictions} onChange={value => change({ restrictions: value, categories: [] })} />
    {filters.restrictions === "with" && <MultiSelectOptions compactActions searchable label="Catégorie de restriction"
      options={categories} selectedValues={filters.categories} onChange={values => change({ categories: values })} />}
  </>;
}

export function ContractExtraFilters({ filters, change, restrictionRows, restrictionsReady, contract, assignment, folders, grid, yearParams }: Props) {
  const chips = extraFilterChips(filters);
  const value = (key: keyof ExtraFilters) => chips.find(chip => key in chip.clear)?.label;
  return <ContractFilterBar shortcuts={[
    { label: "Contrat", icon: FileText, items: contract },
    { label: "Affectation", icon: Building2, items: assignment },
    {
      label: "Sexe", icon: VenusAndMars, value: filters.gender,
      clear: () => change({ gender: "" }),
      render: () => <div className="filter-segments">
        {(["", "Femme", "Homme"] as const).map(gender => <button key={gender} type="button"
          aria-pressed={filters.gender === gender} onClick={() => change({ gender })}>{gender || "Tous"}</button>)}
      </div>
    },
    {
      label: "Alertes", icon: Bell, value: value("alerts"),
      clear: () => change({ alerts: "", documents: [], reasons: [] }),
      render: () => <AlertOptions filters={filters} change={change} />
    },
    {
      label: "Anomalies", icon: CircleAlert, value: value("anomaly"),
      clear: () => change({ anomaly: "" }),
      render: () => (["any", "salary", "spelling"] as const).map(option =>
        <button key={option} type="button" className="filter-group-option contract-anomaly-option"
          disabled={option === "salary" && !grid} aria-pressed={filters.anomaly === option}
          onClick={() => change({ anomaly: filters.anomaly === option ? "" : option })}>
          {anomalyLabels[option]}{filters.anomaly === option && <Check size={16} aria-hidden="true" />}
        </button>)
    },
    {
      label: "Restrictions", icon: Ban, value: value("restrictions"), disabled: !restrictionsReady && !filters.restrictions,
      clear: () => change({ restrictions: "", categories: [] }),
      render: () => <RestrictionOptions filters={filters} change={change} restrictionRows={restrictionRows} />
    },
    {
      label: "Salaire", icon: Banknote, value: value("salaryMode"),
      clear: () => change({ salaryMode: "range", minimum: "", maximum: "" }),
      render: () => <ContractSalaryFilter filters={filters} change={change} grid={grid} yearParams={yearParams} />
    },
    {
      label: "Commentaire", icon: MessageSquareText, value: value("comment"),
      clear: () => change({ comment: "" }),
      render: close => <div className="contract-filter-field contract-comment-search">
        <Search size={17} aria-hidden="true" />
        <input id="contracts-comment-search" type="search" value={filters.comment} aria-label="Commentaire"
          placeholder="Chercher un commentaire…" autoComplete="off"
          onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) close(); }}
          onChange={event => change({ comment: event.target.value })} />
      </div>
    },
    {
      label: "Dossiers", icon: Folder, value: folders.summary,
      clear: () => folders.onChange(allDossiers),
      render: () => <DossierOptions {...folders} />
    }
  ]} />;
}
