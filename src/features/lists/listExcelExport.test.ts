import { beforeEach, describe, expect, it } from "vitest";
import type { SalaryGridEntry } from "../salary-grid/salaryGrid";
import type { Contract } from "../../data/types";
import { createListExcelWorkbook, listContractFormation } from "./listExcelExport";
import type { ContractList } from "./listModel";
import { setStoredContractStartDates } from "../settings/settingsApi";

function contract(id: string, overrides: Partial<Contract> = {}): Contract {
  return { id, workspaceId: "w", applicantId: null, status: "final", gender: "Femme", firstName: "Ana", lastName: "Étienne",
    nif: "001-234-567-8", ninu: "00123456789012345678", address: "Delmas", position: "Infirmière", assignment: "à la Direction générale",
    salaryNumber: 25000.25, salaryText: "", durationMonths: 9, annee_fiscale: "2025-2026", createdAt: "2026-06-01T00:00:00Z", updatedAt: "2026-06-01T00:00:00Z", ...overrides };
}
function list(contracts: Contract[], overrides: Partial<ContractList> = {}): ContractList {
  return { id: "lot", workspaceId: "w", durationMonths: 9, visaNumber: "V-001", version: 1, sealedAt: null, createdAt: "2026-06-01T00:00:00Z", history: [],
    members: contracts.map(c => ({ ...c, nif: c.nif ?? "" })), ...overrides };
}
async function parts(blob: Blob) {
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result as ArrayBuffer); reader.onerror = reject; reader.readAsArrayBuffer(blob);
  });
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder();
  const files = new Map<string, string>();
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameSize = view.getUint16(offset + 26, true);
    const extraSize = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.slice(offset + 30, offset + 30 + nameSize));
    const start = offset + 30 + nameSize + extraSize;
    files.set(name, decoder.decode(bytes.slice(start, start + size))); offset = start + size;
  }
  const sheet = new DOMParser().parseFromString(files.get("xl/worksheets/sheet1.xml")!, "application/xml");
  expect(sheet.querySelector("parsererror")).toBeNull();
  return { files, sheet, value: (ref: string) => sheet.querySelector(`c[r="${ref}"]`)?.textContent };
}
const emblem = new Uint8Array([137, 80, 78, 71]);
beforeEach(() => localStorage.clear());

describe("Excel des lots", () => {
  const gridEntry = (overrides: Partial<SalaryGridEntry> = {}): SalaryGridEntry => ({
    id: "nurse", masculine: "Infirmier de ligne", feminine: "Infirmière de ligne", jobType: "Universitaire",
    category: "Soins", aliases: ["Infirmière"], salaries: [25000.25], source: "", sourceRows: [], notes: "", active: true, version: 1, ...overrides
  });
  it("matches the HIC header, 15 columns, empty spacer and original footer without lot metadata", async () => {
    const contracts = [contract("a", { durationMonths: 12, annee_fiscale: "2026-2027" })];
    const { sheet, value, files } = await parts(createListExcelWorkbook(
      list(contracts, { durationMonths: 12, sealedAt: "2026-12-01" }), contracts, [], emblem
    ));
    expect(value("A4")).toBe("MINISTERE DE LA SANTE PUBLIQUE ET DE LA POPULATION");
    expect(value("A5")).toBe("Tableau résumé de contrat d'Agents Publics");
    expect(value("A6")).toBe("EXERCICE 2026- 2027");
    expect(value("A7")).toBe("CODE BUDGETAIRE:………………………….………………….DISPONIBILITES BUDGETAIRES A LA DATE DE SIGNATURE DU CONTRAT……………………….…………..DATE:………./………./26");
    expect(sheet.querySelector('row[r="8"]')?.textContent).toBe("");
    expect(Array.from(sheet.querySelectorAll('row[r="9"] c'), cell => cell.textContent)).toEqual([
      "No", "NOM", "PRENOM", "NIF", "NINU", "TITRE EMPLOI", "INSTITUTIONS", "DEPARTEMENTS",
      "Universitaire/Technique", "d'expériences", "tâches", "Début", "Fin", "Rémunération", "CSCCA"
    ]);
    expect(sheet.querySelectorAll('row[r="10"] c')).toHaveLength(15);
    expect(value("J10")).toBe("Ancien");
    expect(value("K10")).toBe("Doc. En Annexe");
    expect(value("L10")).toBe("01 Octobre 2026");
    expect(value("M10")).toBe("30 Septembre 2027");
    expect(value("O10")).toBe("");
    expect(value("M11")).toBe("TOTAL");
    expect(value("O11")).toBe("");
    expect(sheet.querySelector('row[r="12"]')?.textContent).toBe("");
    expect(sheet.querySelector('row[r="13"]')?.textContent).toBe("");
    expect(value("B14")).toBe("Dr. Bertrand SINAL");
    expect(value("G14")).toBe("Visa du Controleur Financier");
    expect(value("B15")).toBe("Ministre");
    expect(sheet.querySelector("dimension")?.getAttribute("ref")).toBe("A1:O15");
    expect(sheet.querySelector("oddFooter")?.textContent).toBe('&C&"Helvetica Neue,Regular"&12&K000000&P');
    expect(files.get("xl/worksheets/sheet1.xml")).not.toMatch(/LOT-|V-001|Scellé|En préparation|HTG|Montant sur|contrat\(s\)/);
  });

  it("uses each contract's dates and experience, including configured days and shorter durations", async () => {
    setStoredContractStartDates("w", { 9: "2026-01-12" });
    const starts = ["06 Septembre 2027", "02 Août 2027", "05 Juillet 2027", "07 Juin 2027",
      "03 Mai 2027", "05 Avril 2027", "01 Mars 2027", "01 Février 2027", "12 Janvier 2027",
      "07 Décembre 2026", "02 Novembre 2026", "01 Octobre 2026"];
    for (const [index, start] of starts.entries()) {
      const durationMonths = index + 1;
      const contracts = [contract("a", { durationMonths, annee_fiscale: "2026-2027" })];
      const { value } = await parts(createListExcelWorkbook(list(contracts, { durationMonths }), contracts, [], emblem));
      expect(value("J10")).toBe(durationMonths === 12 ? "Ancien" : "Nouveau");
      expect(value("K10")).toBe("Doc. En Annexe");
      expect(value("L10")).toBe(start);
      expect(value("M10")).toBe("30 Septembre 2027");
    }
  });

  it("identifies prefixed institutions and leaves central offices and unknown departments empty", async () => {
    const contracts = [
      contract("a", { assignment: "au niveau de l’Hôpital de Jérémie" }),
      contract("b", { assignment: "auprès de l’Hôpital de Jérémie" }),
      contract("c"), contract("d", { assignment: "Institution inconnue" })
    ];
    const institutions = [
      {id:"i", label:"Hôpital de Jérémie", department:"Grand’Anse", order:0, addressKeywords:[]},
      {id:"j", label:"Direction générale", institutionType:"Bureau Central", department:"Ouest", order:1, addressKeywords:[]}
    ];
    const { value } = await parts(createListExcelWorkbook(list(contracts), contracts, institutions, emblem));
    expect([value("G10"), value("G11")]).toEqual(["Hôpital de Jérémie", "Hôpital de Jérémie"]);
    expect([value("H10"), value("H11")]).toEqual(["Grand’Anse", "Grand’Anse"]);
    expect([value("G12"), value("H12")]).toEqual(["Direction générale", ""]);
    expect([value("G13"), value("H13")]).toEqual(["Institution inconnue", ""]);
  });

  it("resolves formation from grid aliases, salary, HIC titles and level families, defaulting to Technique", () => {
    const grid = [gridEntry(), gridEntry({id:"conflict", jobType:"Technique", salaries:[45_000]})];
    expect(listContractFormation("infirmiere", grid, 25000.25)).toBe("Universitaire");
    expect(listContractFormation("Infirmière", grid, 45000)).toBe("Technique");
    expect(listContractFormation("Infirmier de ligne", [gridEntry({active:false})])).toBe("Universitaire");
    expect(listContractFormation("Technicienne de laboratoire", [])).toBe("Universitaire");
    expect(listContractFormation("Médecin de service", [])).toBe("Universitaire");
    expect(listContractFormation("Comptable", [gridEntry({ masculine:"Comptable", jobType:"Technique" })])).toBe("Technique");
    expect(listContractFormation("Inspectrice", [gridEntry({masculine:"Inspecteur 1",feminine:"Inspectrice 1"})])).toBe("Universitaire");
    expect(listContractFormation("Infirmière", [gridEntry({jobType:""})])).toBe("Technique");
    expect(listContractFormation("Infirmière", grid)).toBe("Technique");
    expect(listContractFormation("Titre inconnu", [])).toBe("Technique");
    expect(listContractFormation("", [])).toBe("Technique");
  });

  it("only displays a level for a checked grade, including historical titles, aliases and gender", async () => {
    const reference = [1, 2].map(level => gridEntry({
      id: String(level), masculine: "Inspecteur " + level, feminine: "Inspectrice " + level,
      aliases: ["Insp. " + level], salaries: [30000 + level], showLevelInContract: level === 2
    }));
    const contracts = ["à titre d’Inspecteur I", "Inspecteur 2", "Insp. 2", "Inspecteur", "Poste inconnu IV", "Secrétaire 2"].map(
      (position, i) => contract(String(i), { position, salaryNumber: 30002, gender: i === 2 ? "Homme" : "Femme" })
    );
    const { value } = await parts(createListExcelWorkbook(list(contracts), contracts, [], emblem, reference));
    expect(contracts.map((_, i) => value("F" + (10 + i)))).toEqual([
      "Inspectrice", "Inspectrice II", "Inspecteur II", "Inspectrice II", "Poste inconnu", "Secrétaire"
    ]);
    expect(contracts.map((_, i) => value("I" + (10 + i)))).toEqual([
      "Universitaire", "Universitaire", "Universitaire", "Universitaire", "Technique", "Technique"
    ]);
  });

  it("keeps alphabetical order, text identifiers and only the monthly total", async () => {
    const contracts = [contract("z", { lastName: "Louis", firstName: "Louvens", salaryNumber: 100.15 }), contract("a")];
    const { value, sheet } = await parts(createListExcelWorkbook(list(contracts), contracts, [], emblem));
    expect(value("B10")).toBe("ÉTIENNE"); expect(value("C11")).toBe("Louvens");
    expect(value("D10")).toBe("001-234-567-8"); expect(value("E10")).toBe("00123456789012345678");
    expect(sheet.querySelector('c[r="E10"]')?.getAttribute("t")).toBe("inlineStr");
    expect(value("N10")).toBe("25000.25");
    expect(sheet.querySelectorAll("f")).toHaveLength(1);
    expect(sheet.querySelector('c[r="N12"] f')?.textContent).toBe("SUM(N10:N11)");
    expect(sheet.querySelector('c[r="N12"] v')?.textContent).toBe("25100.4");
    expect(value("N13")).toBe("");
  });

  it("keeps the actual fiscal periods when reading a historical mixed lot", async () => {
    const contracts = [contract("a"), contract("b", { annee_fiscale: "2026-2027" })];
    const { value } = await parts(createListExcelWorkbook(list(contracts, { visaNumber: null }), contracts, [], emblem));
    expect(value("A6")).toBe("EXERCICE 2025- 2026 / 2026- 2027");
    expect(value("L10")).toBe("05 Janvier 2026");
    expect(value("L11")).toBe("04 Janvier 2027");
  });

  it("keeps user text literal and escapes XML without creating formulas or invalid controls", async () => {
    const contracts = [contract("a", {ninu: '=HYPERLINK("x")', assignment: "Hôpital & <Centre>\u0001"})];
    const result = await parts(createListExcelWorkbook(list(contracts), contracts, [], emblem));
    expect(result.value("E10")).toBe('=HYPERLINK("x")'); expect(result.value("G10")).toBe("Hôpital & <Centre>");
    expect(result.sheet.querySelectorAll("f")).toHaveLength(1);
  });

  it("matches the reference dimensions and signature positions for a full 188-row lot", async () => {
    const contracts = Array.from({length: 188}, (_, i) => contract(String(i)));
    const { sheet, value, files } = await parts(createListExcelWorkbook(list(contracts, {sealedAt: "2026-09-01"}), contracts, [], emblem));
    expect(sheet.querySelector('c[r="N198"] f')?.textContent).toBe("SUM(N10:N197)");
    expect(value("B201")).toBe("Dr. Bertrand SINAL"); expect(value("B202")).toBe("Ministre");
    expect(sheet.querySelector("dimension")?.getAttribute("ref")).toBe("A1:O202");
    expect(sheet.querySelector("pageSetup")?.getAttribute("orientation")).toBe("landscape");
    expect(sheet.querySelector("pageSetup")?.getAttribute("fitToHeight")).toBe("1");
    expect(sheet.querySelector("pageMargins")?.getAttribute("top")).toBe("0.25");
    expect(sheet.querySelectorAll("mergeCell")).toHaveLength(4);
    expect(sheet.querySelector("pane")).toBeNull();
    expect(files.get("xl/drawings/drawing1.xml")).toContain("twoCellAnchor");
    expect(files.has("xl/media/emblem.png")).toBe(true);
    expect(files.get("xl/styles.xml")).toContain("Times New Roman");
  });

  it("refuses missing, deleted, foreign, changed or incompatible contracts and empty lists", () => {
    const c = contract("a"); const lot = list([c]);
    expect(() => createListExcelWorkbook(list([]), [], [], emblem)).toThrow(/Ajoutez/);
    expect(() => createListExcelWorkbook(lot, [], [], emblem)).toThrow(/disponibles/);
    for (const changes of [{deletedAt: "2026-09-20"}, {workspaceId: "another"}, {durationMonths: 6}, {salaryNumber: 1}, {nif: "changed"}, {salaryNumber: Infinity}]) {
      expect(() => createListExcelWorkbook(lot, [{...c, ...changes}], [], emblem)).toThrow();
    }
  });
});
