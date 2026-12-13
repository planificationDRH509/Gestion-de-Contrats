import { describe, expect, it } from "vitest";
import type { Dossier } from "../data/types";
import { dossierTrail, getDossierPath, getDossierColor, getDossierActivityDate } from "./dossier";

const dossier = (id: string, parentId?: string): Dossier => ({
  id, name: id, workspaceId: "w", status: "active", parentId, isEphemeral: false, priority: "normal",
  contractTargetCount: 0, createdAt: "2020-01-01", updatedAt: ""
});

describe("dossier paths", () => {
  it("uses the complete path, even below a classified parent", () => {
    const list = [dossier("Service", "Nord"), dossier("Équipe", "Service"), { ...dossier("Nord"), status: "classified" as const }];
    expect(getDossierPath(list, "Équipe")).toBe("Nord / Service / Équipe");
    expect(getDossierPath(list, "Nord")).toBe("Nord");
    expect(getDossierPath(list, "unknown")).toBe("");
  });
  it("tolerates partly synchronized hierarchies without leaving the workspace", () => {
    const list = [dossier("A","B"), dossier("B","A"), dossier("C","missing"),
      dossier("D","E"), { ...dossier("E"), workspaceId: "other" }];
    const index = new Map(list.map(d => [d.id,d]));
    expect(dossierTrail(index,"A").map(d => d.id)).toEqual(["B","A"]);
    expect(getDossierPath(list, "C")).toBe("C");
    expect(getDossierPath(list, "D")).toBe("D");
  });
  it("does not rewrite legacy values to display or sort them", () => {
    const old = Object.freeze(dossier("Ancien"));
    expect(getDossierColor(old)).toMatch(/^#[0-9a-f]{6}$/);
    expect(getDossierColor({ ...old, name: "Renommé" })).toBe(getDossierColor(old));
    expect(getDossierColor({ ...old, color: "#abcdef" })).toBe("#abcdef");
    expect(getDossierActivityDate(old)?.toISOString()).toBe("2020-01-01T00:00:00.000Z");
    expect(old).not.toHaveProperty("color");
  });
});
