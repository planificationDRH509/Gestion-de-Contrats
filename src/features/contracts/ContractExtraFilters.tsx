import { useMemo, useState } from "react";
import { Banknote, Bell, Ban, Building2, Check, CircleAlert, FileText, Folder, MessageSquareText, Search, VenusAndMars, type LucideIcon } from "lucide-react";
import type { ContractListParams, Dossier } from "../../data/types";
import { DossierChoice, useDossierChoices } from "../dossiers/DossierSelectOptions";
import { listName, type ContractList } from "../lists/listModel";
import { LotCover, lotStyle } from "../lists/LotCover";
import { MagnetName, magnetStyle } from "../lists/LotMagnets";
import { useListOrder } from "../lists/useListOrder";
import { ContractFilterBar, type FilterItem } from "./ContractFilterBar";
import type { SalaryGridEntry } from "../salary-grid/salaryGrid";
import { ContractSalaryFilter } from "./ContractSalaryFilter";
import { MultiSelectOptions, type MultiSelectOptionsProps } from "../../app/components/MultiSelectDropdown";
import { alertDocuments } from "./contractAlertDocuments";
import {
  alertReasons, categoryKey, reasonLabels, type ExtraFilters
} from "./contractFilterCriteria";

const anomalyLabels = {
  any: "Avec anomalie",
  without: "Sans anomalie",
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
  lots: FilterItem;
  step: FilterItem;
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

export function PositionOptions({ positions, types }: {
  positions: MultiSelectOptionsProps;
  types: MultiSelectOptionsProps;
}) {
  const [tab, setTab] = useState<"Fonctions" | "Type de personnel">("Fonctions");
  const options = { Fonctions: positions, "Type de personnel": types };
  return <>
    <div className="filter-tabs">
      {(["Fonctions", "Type de personnel"] as const).map(name => {
        const count = options[name].selectedValues.length;
        return <button key={name} type="button" aria-label={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
          {name}{count > 0 && <span>{count}</span>}
        </button>;
      })}
    </div>
    <MultiSelectOptions key={tab} {...options[tab]} />
  </>;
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

export type LotFilter = string[] | "with" | "without";

export function LotOptions({ lists, workspaceId, userId, year, filter, onChange }: {
  lists: ContractList[];
  workspaceId: string;
  userId: string;
  year: string;
  filter: LotFilter;
  onChange: (filter: LotFilter) => void;
}) {
  const { blocks } = useListOrder(lists, workspaceId, userId, year);
  const choices = useMemo(() => new Map(lists.map(lot => [
    lot.id, { name: listName(lot), reference: lot.visaNumber || lot.id.slice(0, 8), sealed: Boolean(lot.sealedAt) }
  ])), [lists]);
  const labels = new Map(blocks.flatMap(({ magnet, lots }) => lots.map(({ id }) => {
    const { name, reference } = choices.get(id)!;
    return [id, [name, reference, magnet?.label].filter(Boolean).join(" · ")] as const;
  })));
  const mode = Array.isArray(filter) ? (filter.length ? "with" : "") : filter;
  return <>
    <Presence value={mode} all="Tous" onChange={value => onChange(value || [])} />
    {mode !== "without" && <MultiSelectOptions searchable compactActions label="Lots"
      options={[...labels.keys()]} getOptionLabel={id => labels.get(id)!}
      selectedValues={Array.isArray(filter) ? filter : []} onChange={onChange}
      renderOptions={(visible, render) => {
        const shown = new Set(visible);
        return blocks.map(({ key, magnet, lots }) => {
          const rows = lots.filter(lot => shown.has(lot.id)).map(lot => render(lot.id));
          if (!rows.length || !magnet) return rows;
          return <div key={key} role="group" aria-label={magnet.label} className="lot-filter-magnet" style={magnetStyle(magnet)}>
            <MagnetName magnet={magnet} />
            {rows}
          </div>;
        });
      }}
      renderOption={id => {
        const { name, reference, sealed } = choices.get(id)!;
        return <span className="filing-choice" style={lotStyle(id)}>
          <LotCover sealed={sealed} decorative />
          <span className="filing-label"><strong>{name}</strong><small>{reference}</small></span>
        </span>;
      }} />}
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

function AnomalyOptions({ filters: { anomaly }, change, grid }: Pick<Props, "filters" | "change" | "grid">) {
  const mode = anomaly === "without" ? "without" : anomaly ? "with" : "";
  return <>
    <Presence value={mode} onChange={value => change({ anomaly: value === "with" ? "any" : value })} />
    {mode === "with" && (["salary", "spelling"] as const).map(option =>
      <button key={option} type="button" className="filter-group-option contract-anomaly-option"
        disabled={option === "salary" && !grid} aria-pressed={anomaly === option}
        onClick={() => change({ anomaly: anomaly === option ? "any" : option })}>
        {anomalyLabels[option]}{anomaly === option && <Check size={16} aria-hidden="true" />}
      </button>)}
  </>;
}

export function ContractExtraFilters({ filters, change, restrictionRows, restrictionsReady, contract, assignment, folders, lots, step, grid, yearParams }: Props) {
  const chips = extraFilterChips(filters);
  const value = (key: keyof ExtraFilters) => chips.find(chip => key in chip.clear)?.label;
  const contractItems: FilterItem[] = [
    ...contract,
    {
      label: "Sexe", icon: VenusAndMars, value: filters.gender,
      clear: () => change({ gender: "" }),
      render: () => <div className="filter-segments">
        {(["", "Femme", "Homme"] as const).map(gender => <button key={gender} type="button"
          aria-pressed={filters.gender === gender} onClick={() => change({ gender })}>{gender || "Tous"}</button>)}
      </div>
    },
    {
      label: "Salaire", icon: Banknote, value: value("salaryMode")?.replace(/^Salaire /, ""),
      clear: () => change({ salaryMode: "range", minimum: "", maximum: "" }),
      render: () => <ContractSalaryFilter filters={filters} change={change} grid={grid} yearParams={yearParams} />
    }
  ];
  return <ContractFilterBar shortcuts={[
    { label: "Contrat", icon: FileText, items: contractItems },
    { label: "Affectation", icon: Building2, items: assignment },
    {
      label: "Alertes", icon: Bell, value: value("alerts"),
      clear: () => change({ alerts: "", documents: [], reasons: [] }),
      render: () => <AlertOptions filters={filters} change={change} />
    },
    {
      label: "Anomalies", icon: CircleAlert, value: value("anomaly"),
      clear: () => change({ anomaly: "" }),
      render: () => <AnomalyOptions filters={filters} change={change} grid={grid} />
    },
    {
      label: "Restrictions", icon: Ban, value: value("restrictions"), disabled: !restrictionsReady && !filters.restrictions,
      clear: () => change({ restrictions: "", categories: [] }),
      render: () => <RestrictionOptions filters={filters} change={change} restrictionRows={restrictionRows} />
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
    },
    lots,
    step
  ]} />;
}
