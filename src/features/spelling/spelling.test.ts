import { describe, expect, it } from "vitest";
import { analyseSpelling, type SpellingInput } from "./spelling";

const audit = (input: Partial<SpellingInput>) =>
  analyseSpelling({ contracts: [], positions: [], institutions: [], grid: [], ...input });

function copies(count: number, position: string, assignment = "") {
  return Array.from({ length: count }, () => ({ position, assignment }));
}

describe("Orthographe", () => {
  it("counts exact occurrences separately from catalogue entries, without touching the input", () => {
    const input = {
      contracts: [...copies(12, "Médecin"), ...copies(2, "Medecin")],
      positions: [{ label: "Medecin" }],
      grid: [{ masculine: "Medecin", feminine: "Medecin" }]
    };
    const before = structuredClone(input);
    expect(audit(input)).toEqual([expect.objectContaining({
      kind: "position", original: "Medecin", proposed: "Médecin", reasons: ["Accent"],
      contracts: 2, matchingContracts: 12, sources: ["Grille salariale", "Suggestions"]
    })]);
    expect(input).toEqual(before);
  });

  it("compares complete titles and recurring terms across otherwise distinct labels", () => {
    const contracts = ["Nord", "Sud", "Est", "Ouest"].map(location => ({
      position: "Bibliothécaire", assignment: "Centre de santé du " + location
    }));
    const findings = audit({ contracts: [
      ...contracts, ...copies(1, "Bibliothècaire", "Centre de Sante des Îles"),
      ...copies(1, "Bibliothéacire en chef", "Centre de satné de la Vallée")
    ] });
    expect(findings).toHaveLength(4);
    expect(findings.map(f => f.proposed)).toEqual(expect.arrayContaining([
      "Bibliothécaire", "Bibliothécaire en chef", "Centre de santé des Îles", "Centre de santé de la Vallée"
    ]));
  });

  it("retains prepositions, names, acronyms and grades through multiple corrections", () => {
    const rows = audit({ contracts: [
      ...copies(10, "Technicien de laboratoire II", "Hôpital Universitaire Saint-Joseph"),
      ...copies(1, "à titre de Techncien de laboraroire II", "à l’Hôptial Universitair Sainte-Marie (HCR)")
    ] });
    expect(rows.map(f => f.proposed)).toEqual(expect.arrayContaining([
      "à titre de Technicien de laboratoire II", "à l’Hôpital universitaire Sainte-Marie (HCR)"
    ]));
  });

  it("signale les majuscules descriptives même sans variante ou si elles sont majoritaires", () => {
    const rows = audit({ contracts: [
      ...copies(20, "Agent de Protocole", "Centre de Santé de Bas-Fond Philomène"),
      ...copies(1, "Agent de protocole", "Centre de santé de Bas-Fond Philomène"),
      ...copies(1, "Commis Administratif II", "Direction des Ressources Humaines"),
      ...copies(1, "Infirmière De Ligne", "Centre Communautaire de Santé de La Chapelle")
    ] });
    expect(rows.map(row => row.proposed).sort()).toEqual([
      "Agent de protocole", "Centre de santé de Bas-Fond Philomène",
      "Commis administratif II", "Direction des ressources humaines",
      "Infirmière de ligne", "Centre communautaire de santé de La Chapelle"
    ].sort());
    expect(rows.every(row => row.reasons.join() === "Majuscule")).toBe(true);
  });

  it("combine casse et accents et préserve les prépositions, les sigles et les niveaux", () => {
    const rows = audit({
      grid: [{ masculine: "technicien en Maintenance Informatique S.2", feminine: "Technicienne en maintenance informatique S.2" }],
      positions: [{ label: "à titre de MEDECIN GENERALISTE II" }],
      institutions: [
        { label: "au sein de l’HOPITAL COMMUNAUTAIRE DE REFERENCE de Saint-Marc (HCR)" },
        { label: "à la direction De La Sante Et De La Famille (DSF)" }
      ]
    });
    expect(rows.map(row => row.proposed).sort()).toEqual([
      "Technicien en maintenance informatique S.2", "à titre de Médecin généraliste II",
      "au sein de l’Hôpital communautaire de référence de Saint-Marc (HCR)",
      "à la Direction de la santé et de la famille (DSF)"
    ].sort());
    for (const row of rows.filter(row => row.kind === "institution")) {
      expect(row.reasons).toEqual(expect.arrayContaining(["Accent", "Majuscule"]));
    }
  });

  it("conserve les noms propres et les abréviations ambiguës", () => {
    expect(audit({ contracts: [
      ...copies(1, "Agent douanier J.1", "Bureau départemental du Centre"),
      ...copies(1, "Agent de liaison II", "Hôpital universitaire La Paix"),
      ...copies(1, "Agent de liaison (OSED)", "Hôpital de l’Université d’État d’Haïti (HUEH)"),
      ...copies(1, "Tech. Élec. 1", "Centre de santé de Bas-Fond Philomène"),
      ...copies(1, "Agent de santé communautaire polyvalent (ASCP)", "l’Hôpital général de Jacmel"),
      ...copies(1, "Technicien VIH/SIDA", "Hôpital Sainte-Thérèse de Petit-Trou"),
      ...copies(1, "Agente de santé ASCP", "UAS d’Anse-à-Veau")
    ] })).toEqual([]);
  });

  it("finds stand-alone catalogue entries, both genders, duplicated expressions and spacing", () => {
    const findings = audit({
      positions: [{ label: " Agent  de securite ", labelFeminine: "Infirmiere" }],
      grid: [{ masculine: "Ingenieur", feminine: "Ingenieure" }],
      institutions: [
        { label: "Hôpital Hôpital des Cayes" },
        { label: "Centre de santé Centre de santé de Jacmel" },
        { label: "Direction sanitaire sanitaire du Nord" }
      ]
    });
    expect(findings.map(f => f.proposed)).toEqual(expect.arrayContaining([
      "Agent de sécurité", "Infirmière", "Ingénieur", "Ingénieure", "Hôpital des Cayes",
      "Centre de santé de Jacmel", "Direction sanitaire du Nord"
    ]));
    expect(findings.every(f => f.contracts === 0)).toBe(true);
  });

  it("does not adopt a frequent missing accent or confuse an institution with another", () => {
    const rows = audit({ contracts: [
      ...copies(40, "Medecin", "Centre de santé de Jacmel"),
      ...copies(2, "Médecin", "Centre de santé de Santo"),
      ...copies(1, "Médecin", "Hôpital Sainte-Anne"),
      ...copies(1, "Médecin", "Centre de santé de Jacmelot")
    ] });
    expect(rows).toEqual([expect.objectContaining({ original: "Medecin", proposed: "Médecin" })]);
  });

  it("uses word evidence when the complete proposed institution has never appeared", () => {
    const rows = audit({ contracts: [
      ...copies(12, "", "Hôpital des Cayes"),
      ...copies(3, "", "Hôpital de Jacmel"),
      ...copies(5, "", "Hopital Saint-Michel")
    ] });
    expect(rows).toEqual([expect.objectContaining({
      proposed: "Hôpital Saint-Michel", contracts: 5, matchingContracts: 0,
      example: { term: "Hôpital", contracts: 15 }
    })]);
  });

  it("keeps a specialty separate from the profession and uses the context of charge", () => {
    const rows = audit({ contracts: [
      ...copies(12, "Chirurgien", "Centre de prise en charge"),
      ...copies(12, "Pharmacien"),
      ...copies(1, "Chef du service de chirurgie"),
      ...copies(1, "Technicien en pharmacie"),
      ...copies(1, "Charge de la prise en charge")
    ] });
    expect(rows.map(f => f.proposed)).toEqual(["Chargé de la prise en charge"]);
  });

  it("only restores a place name's accent with strong evidence for that same institution", () => {
    const rows = audit({ contracts: [
      ...copies(12, "", "Hôpital de Jérémie"),
      ...copies(1, "", "Hôpital de Jeremie"),
      ...copies(1, "", "Centre de santé de Jeremie")
    ] });
    expect(rows.map(f => f.proposed)).toEqual(["Hôpital de Jérémie"]);
  });

  it("leaves real differences, tied spellings, numbers and proper names alone", () => {
    expect(audit({ contracts: [
      ...copies(20, "Agent de liaison I", "Hôpital Saint-Marc"),
      ...copies(20, "Gynécologue", "Hôpital Marie"),
      ...copies(20, "Assistant administratif", "Centre de santé de Gros-Morne"),
      ...copies(1, "Agente de liaison II", "Hôpital Mario"),
      ...copies(1, "Assistante administrative", "Hôpital Saint-Mard"),
      ...copies(1, "Médecin en gynécologie", "Hôpital Marie Marie"),
      ...copies(1, "Chef de service", "HCR"),
      ...copies(1, "Cheffe de service", "UAS"),
      ...copies(3, "Archiviste", "Bureau de Bellevue"),
      ...copies(3, "Archviste", "Bureau de Belleville")
    ] })).toEqual([]);
  });
});
