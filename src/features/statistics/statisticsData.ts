import type { Contract } from "../../data/types";
import { CENTRAL_OFFICE, normalizeInstitution, type InstitutionSuggestion } from "../../lib/institutions";

export type FilterType = "all" | "today" | "week" | "month" | "quarter" | "custom";

const haitiCalendar = new Intl.DateTimeFormat("fr-CA", {
  timeZone: "America/Port-au-Prince",
  year: "numeric", month: "2-digit", day: "2-digit"
});

export function statisticsDay(date: Date) {
  return haitiCalendar.format(date);
}

const dayMs = 86_400_000;

export function activityForPeriod<T extends Pick<Contract, "createdAt">>(
  candidates: T[], period: FilterType, startDate: string, endDate: string, now = new Date()
) {
  const today = statisticsDay(now);
  const weekStart = now.getTime() - 7 * dayMs;
  let from = today;
  let to = today;
  if (period === "custom") {
    from = startDate;
    to = endDate;
  } else if (period === "week") {
    from = statisticsDay(new Date(weekStart));
  } else if (period === "month" || period === "quarter") {
    const start = new Date(today);
    start.setUTCMonth(start.getUTCMonth() - (period === "month" ? 1 : 3));
    from = start.toISOString().slice(0, 10);
  }

  const counts = new Map<string, number>();
  let firstDay = "";
  let lastDay = "";
  const contracts = candidates.filter(contract => {
    const created = new Date(contract.createdAt);
    if (!Number.isFinite(created.getTime())) return period === "all";
    // A date without a time is already a calendar day, not a UTC instant.
    const day = /^\d{4}-\d{2}-\d{2}$/.test(contract.createdAt)
      ? contract.createdAt : statisticsDay(created);
    if (period !== "all") {
      if (!from || !to || day < from || day > to) return false;
      if (period !== "custom" && created > now) return false;
      if (period === "week" && created.getTime() < weekStart) return false;
    }
    if (!firstDay || day < firstDay) firstDay = day;
    if (day > lastDay) lastDay = day;
    counts.set(day, (counts.get(day) ?? 0) + 1);
    return true;
  });

  const evolutionData: { date: string; count: number }[] = [];
  if (counts.size) {
    // Native date inputs emit years like 0002 while typing 2026. For extreme
    // ranges omit empty margins, never the activity inside the selected period.
    if (period === "all" || Date.parse(to) - Date.parse(from) > 10_000 * dayMs) {
      from = firstDay;
      to = lastDay;
    }
    // UTC steps on calendar keys keep days consecutive across changes of offset.
    const last = Date.parse(to);
    for (let cursor = Date.parse(from); cursor <= last; cursor += dayMs) {
      const date = new Date(cursor).toISOString().slice(0, 10);
      evolutionData.push({ date, count: counts.get(date) ?? 0 });
    }
  }
  return { contracts, evolutionData };
}

export function contributorStatistics(
  contracts: Pick<Contract, "createdBy">[], names: Record<string, string>
) {
  const totals = new Map<string, number>();
  for (const { createdBy } of contracts) {
    const id = createdBy?.trim();
    if (id) totals.set(id, (totals.get(id) ?? 0) + 1);
  }
  const ranking = Array.from(totals, ([id, count]) => ({ name: names[id] || id, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
  return { total: totals.size, ranking };
}

type LocationCount = { name: string; count: number };

export function assignmentStatistics(
  contracts: Pick<Contract, "assignment">[], institutions: InstitutionSuggestion[]
) {
  const locations = new Map(institutions.map(entry => [normalizeInstitution(entry.label), entry]));
  const assignments = new Set<string>();
  const departments = new Map<string, LocationCount & { communes: Map<string, LocationCount> }>();
  for (const { assignment } of contracts) {
    const key = normalizeInstitution(assignment || "");
    if (key) assignments.add(key);
    const institution = key ? locations.get(key) : undefined;
    const central = institution?.institutionType === CENTRAL_OFFICE;
    const department = central ? CENTRAL_OFFICE : institution?.department?.trim() || "Non renseigné";
    const departmentKey = normalizeInstitution(department);
    let group = departments.get(departmentKey);
    if (!group) {
      group = { name: department, count: 0, communes: new Map() };
      departments.set(departmentKey, group);
    }
    group.count++;
    if (central) continue;
    const commune = institution?.commune?.trim() || "Non renseignée";
    const communeKey = normalizeInstitution(commune);
    const row = group.communes.get(communeKey);
    if (row) row.count++;
    else group.communes.set(communeKey, { name: commune, count: 1 });
  }
  const byCount = (a: LocationCount, b: LocationCount) =>
    b.count - a.count || a.name.localeCompare(b.name, "fr");
  return {
    total: assignments.size,
    departments: Array.from(departments.values(), ({ name, count, communes }) => ({
      name, count, communes: Array.from(communes.values()).sort(byCount)
    })).sort(byCount)
  };
}
