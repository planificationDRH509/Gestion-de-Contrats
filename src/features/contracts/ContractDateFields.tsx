import { useState } from "react";
import type { ContractDateFilterMode } from "../../data/types";
import { getTodayDateInputValue } from "../../lib/contractDateFilters";

type Props = {
  mode: ContractDateFilterMode;
  day: string;
  start: string;
  end: string;
  onApply: (mode: "day" | "range", start: string, end?: string) => void;
};

export function ContractDateFields({ mode, day, start, end, onApply }: Props) {
  const [range, setRange] = useState(mode === "range");
  const [date, setDate] = useState(() => mode === "day" ? day : getTodayDateInputValue());
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(end);
  const reversed = Boolean(from && to && from > to);
  const canApply = range ? Boolean(from && to && !reversed) : Boolean(date);

  return <form className="contract-filter-field contract-date-fields" onSubmit={event => {
    event.preventDefault();
    if (!canApply) return;
    if (range) onApply("range", from, to);
    else onApply("day", date);
  }}>
    <div className="filter-segments">
      <button type="button" aria-pressed={!range} onClick={() => setRange(false)}>Jour précis</button>
      <button type="button" aria-pressed={range} onClick={() => setRange(true)}>Période</button>
    </div>
    {range ? <>
      <label>Du<input type="date" aria-label="Date de début" required value={from}
        onChange={event => setFrom(event.target.value)} /></label>
      <label>Au<input type="date" aria-label="Date de fin" required value={to} min={from}
        aria-invalid={reversed} onChange={event => setTo(event.target.value)} /></label>
      {reversed && <div className="helper-text" role="alert" style={{ color: "#b91c1c" }}>
        La date de début doit être antérieure ou égale à la date de fin.
      </div>}
      <button className="btn btn-outline" type="submit" disabled={!canApply}>Appliquer la période</button>
    </> : <div className="contract-date-day">
      <input type="date" aria-label="Date précise" required value={date} onChange={event => setDate(event.target.value)} />
      <button className="btn btn-outline" type="submit" disabled={!canApply}>Appliquer</button>
    </div>}
  </form>;
}
