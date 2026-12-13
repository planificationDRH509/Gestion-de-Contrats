import { useMemo, type CSSProperties } from "react";
import { useQueries } from "@tanstack/react-query";
import type { ContractListParams } from "../../data/types";
import type { SalaryGridEntry } from "../salary-grid/salaryGrid";
import { fetchContractsList } from "./contractsApi";
import { salaryBounds, type ExtraFilters } from "./contractFilterCriteria";

type Props = {
  filters: ExtraFilters;
  change: (patch: Partial<ExtraFilters>) => void;
  grid?: SalaryGridEntry[];
  yearParams: ContractListParams;
};

const currency = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });

export function ContractSalaryFilter({ filters, change, grid, yearParams }: Props) {
  const { minimum, maximum, salaryMode } = filters;
  const { min, max, invalidMin, invalidMax } = salaryBounds(filters);
  const amounts = useMemo(() => grid?.filter(entry => entry.active).flatMap(entry => entry.salaries) ?? [], [grid]);
  // An offline device may have contracts but no grid. Never derive the steps from just the visible page.
  const fallback = !amounts.length && salaryMode === "range" ? [{
    queryKey: ["contracts", yearParams],
    queryFn: () => fetchContractsList(yearParams),
    networkMode: "always" as const
  }] : [];
  const [year] = useQueries({ queries: fallback });
  const salaries = useMemo(() => {
    const values = amounts.length ? amounts : year?.data?.items.map(item => item.salaryNumber) ?? [];
    return [...new Set(values.filter(value => Number.isFinite(value) && value > 0).map(value => Math.round(value * 100)))];
  }, [amounts, year?.data]);
  const steps = useMemo(() => {
    const values = new Set(salaries);
    if (min !== undefined && !invalidMin) values.add(min);
    if (max !== undefined && !invalidMax) values.add(max);
    return [...values].sort((a, b) => a - b);
  }, [salaries, min, max, invalidMin, invalidMax]);

  // The outermost positions leave one side open, including salaries outside the grid.
  const end = steps.length + 1;
  const low = min === undefined || invalidMin ? 0 : steps.indexOf(min) + 1;
  const high = max === undefined || invalidMax ? end : steps.indexOf(max) + 1;
  const amountAt = (index: number) => index === 0 || index === end ? "" : String(steps[index - 1] / 100);
  const valueText = (index: number) => index === 0 ? "Sans minimum" : index === end ? "Sans maximum"
    : currency.format(steps[index - 1] / 100) + " HTG";
  const hasSlider = salaryMode === "range" && salaries.length > 0;

  return <div id="contracts-salary-filter" className="contract-filter-field contract-salary-fields">
    <div className="filter-segments">
      {(["range", "exact", "outside"] as const).map((mode, index) =>
        <button key={mode} type="button" aria-pressed={mode === salaryMode} disabled={mode === "outside" && !grid}
          onClick={() => {
            if (mode !== salaryMode) change({ salaryMode: mode, minimum: "", maximum: "" });
          }}>{["Intervalle", "Exact", "Hors grille"][index]}</button>)}
    </div>
    {salaryMode !== "outside" && <input inputMode="decimal" value={minimum} aria-invalid={invalidMin}
      aria-label={salaryMode === "exact" ? "Salaire exact" : "Salaire minimum"}
      placeholder={salaryMode === "exact" ? "Montant" : "Min."} onChange={event => change({ minimum: event.target.value })} />}
    {hasSlider && <div className="salary-range" style={{
      "--low": low / end, "--high": high / end, "--mid": (low + high) / (2 * end)
    } as CSSProperties}>
      <input type="range" min={0} max={end} step={1} value={low}
        aria-label="Palier minimum" aria-valuetext={valueText(low)}
        onChange={event => change({ minimum: amountAt(Math.min(event.target.valueAsNumber, high, end - 1)) })} />
      <input type="range" min={0} max={end} step={1} value={high}
        aria-label="Palier maximum" aria-valuetext={valueText(high)}
        onChange={event => change({ maximum: amountAt(Math.max(event.target.valueAsNumber, low, 1)) })} />
    </div>}
    {salaryMode === "range" && <input inputMode="decimal" value={maximum} aria-invalid={invalidMax}
      aria-label="Salaire maximum" placeholder="Max." onChange={event => change({ maximum: event.target.value })} />}
  </div>;
}
