import { describe, expect, it } from "vitest";
import { activityForPeriod, assignmentStatistics, contributorStatistics, statisticsDay } from "./statisticsData";

const row = (createdAt: string) => ({ createdAt });

describe("statistics by day in Port-au-Prince", () => {
  it("includes both local boundaries of a custom day even after midnight UTC", () => {
    const now = new Date("2026-12-12T04:59:59.999Z");
    const day = statisticsDay(now);
    expect(day).toBe("2026-12-11");
    const rows = [
      row("2026-12-11T04:59:59.999Z"), row("2026-12-11T05:00:00Z"),
      row("2026-12-11"), row("2026-12-12T04:59:59.999Z"), row("2026-12-12T05:00:00Z")
    ];
    const custom = activityForPeriod(rows, "custom", day, day, now);
    expect(custom.contracts).toEqual(rows.slice(1, 4));
    expect(custom.evolutionData).toEqual([{ date: day, count: 3 }]);
    expect(activityForPeriod(rows, "today", "", "", now)).toEqual(custom);
  });

  it("keeps zeroes, isolated entries and both ends of the selected range", () => {
    const rows = [
      ...Array.from({ length: 12 }, () => row("2026-12-09T14:00:00Z")),
      row("2026-12-10T14:00:00Z"),
      ...Array.from({ length: 10 }, () => row("2026-12-12T14:00:00Z"))
    ];
    const now = new Date("2026-12-13T17:00:00Z");
    const custom = activityForPeriod(rows, "custom", "2026-12-08", "2026-12-13", now);
    expect(custom.evolutionData.map(day => day.count)).toEqual([0, 12, 1, 0, 10, 0]);
    for (const period of ["week", "month", "quarter"] as const) {
      const result = activityForPeriod(rows, period, "", "", now);
      expect(result.evolutionData.slice(-6)).toEqual(custom.evolutionData);
      expect(result.evolutionData.reduce((sum, day) => sum + day.count, 0)).toBe(23);
    }
    expect(activityForPeriod(rows, "all", "", "").evolutionData).toEqual(custom.evolutionData.slice(1, -1));
  });

  it("keeps consecutive local dates across the change of offset", () => {
    const rows = [row("2026-03-08T04:30:00Z"), row("2026-03-09T04:30:00Z")];
    expect(activityForPeriod(rows, "custom", "2026-03-07", "2026-03-09").evolutionData).toEqual([
      { date: "2026-03-07", count: 1 },
      { date: "2026-03-08", count: 0 },
      { date: "2026-03-09", count: 1 }
    ]);
  });

  it("does not include unrelated dates on an empty or reversed range", () => {
    const rows = [row("2026-12-11T13:40:00Z")];
    for (const start of ["", "2026-12-12"]) {
      expect(activityForPeriod(rows, "custom", start, "2026-12-11")).toEqual({ contracts: [], evolutionData: [] });
    }
  });

  it("keeps the chart bounded during intermediate year keystrokes", () => {
    const rows = [row("2026-12-09T16:00:00Z"), row("2026-12-11T17:00:00Z")];
    for (const year of ["0002", "0020", "0202"]) {
      const { contracts, evolutionData } = activityForPeriod(rows, "custom", year + "-12-09", "2026-12-11");
      expect(contracts).toEqual(rows);
      expect(evolutionData.map(day => day.count)).toEqual([1, 0, 1]);
    }
  });
});

it("counts individual contributor IDs, including namesakes, before taking the top eight", () => {
  const rows = [...Array.from({ length: 10 }, (_, i) => ({ createdBy: String(i) })),
    { createdBy: "9" }, { createdBy: null }, { createdBy: "" }];
  const result = contributorStatistics(rows, { "0": "Alex Jean", "9": "Alex Jean" });
  expect(result.total).toBe(10);
  expect(result.ranking).toHaveLength(8);
  expect(result.ranking[0]).toEqual({ name: "Alex Jean", count: 2 });
  expect(result.ranking[1]).toEqual({ name: "Alex Jean", count: 1 });
});

it("distinguishes central offices from missing locations without counting a commune", () => {
  const locations = ["Direction générale", "Unité juridique"].map((label, order) => ({
    id: String(order), label, order, addressKeywords: [], institutionType: "Bureau Central", department: "Ouest"
  }));
  const rows = ["Direction générale", "Unité juridique", "Sans fiche"].map(assignment => ({ assignment }));
  expect(assignmentStatistics(rows, locations).departments).toEqual([
    { name: "Bureau Central", count: 2, communes: [] },
    { name: "Non renseigné", count: 1, communes: [{ name: "Non renseignée", count: 1 }] }
  ]);
});

it("keeps all contracts in the geographical breakdown, including those without a match", () => {
  const locations = [
    { id: "1", label: "Hôpital A", department: "Ouest", commune: "Delmas" },
    { id: "2", label: "Centre B", department: " OUEST ", commune: "Delmas" },
    { id: "3", label: "Centre C", department: "Nord", commune: null },
    { id: "4", label: "Centre D", department: "Sud", commune: "Les Cayes" }
  ].map((entry, order) => ({ ...entry, addressKeywords: [], order }));
  const rows = ["Hopital A", "Hopital A", "Centre B", "Centre C", "Sans fiche", ""].map(assignment => ({ assignment }));
  const result = assignmentStatistics(rows, locations);
  expect(result.total).toBe(4);
  expect(result.departments).toEqual([
    { name: "Ouest", count: 3, communes: [{ name: "Delmas", count: 3 }] },
    { name: "Non renseigné", count: 2, communes: [{ name: "Non renseignée", count: 2 }] },
    { name: "Nord", count: 1, communes: [{ name: "Non renseignée", count: 1 }] }
  ]);
});
