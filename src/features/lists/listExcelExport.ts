import { contractGridTitle, matchingEntries, normalizeTitle, salaryGroupForPosition, salaryTitleGrade, type SalaryGridEntry } from "../salary-grid/salaryGrid";
import type { Contract } from "../../data/types";
import { createExcelPackageBlob, escapeExcelXml as xml } from "../../lib/excelExport";
import { getContractFiscalYear } from "../../lib/contractDateFilters";
import { normalizeInstitution, normalizeInstitutionLocation, type InstitutionSuggestion } from "../../lib/institutions";
import { formatFirstName, formatLastName } from "../../lib/format";
import { stripSuggestionPrefix } from "../../lib/suggestionPrefixes";
import { formatReferenceDate, getContractPeriod } from "../contracts/contractPeriod";
import { splitInstitutionName } from "../institutions/institutionPrepositions";
import { listTotals, sortedMembers, type ContractList } from "./listModel";
import styles from "./excel/styles.json";

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const letters = "ABCDEFGHIJKLMNO";
const firstContractRow = 10;

type CellValue = string | number | { formula: string; value: number };
type RowValues = Record<string, CellValue>;

function cell(ref: string, style: number, value?: CellValue) {
  const start = `<c r="${ref}" s="${style}"`;
  if (value === undefined || value === "") return `${start}/>`;
  // The only formula is the monthly total. User data always stays literal.
  if (typeof value === "string") return `${start} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  if (typeof value === "number") return `${start}><v>${value}</v></c>`;
  return `${start}><f>${xml(value.formula)}</f><v>${value.value}</v></c>`;
}

export function listContractDates(contract: Contract) {
  const { startDate, endDate } = getContractPeriod(contract);
  return [formatReferenceDate(startDate), formatReferenceDate(endDate)];
}

// The HIC model also covers jobs that are absent from the salary grid.
const universityTitles = new Set([
  "Technicienne de laboratoire", "Médecin de service", "Médecin généraliste", "Directeur médical",
  "Infirmière de ligne", "Comptable", "Assistante Administrative", "Administrateur adjoint",
  "Gynécologue", "Technicien de laboratoire", "Administrateur", "Infirmière spécialiste en santé communautaire",
  "Infirmière Anesthésiste", "Comptable J.3", "Chef Personnel", "Professionnel junior II"
].map(normalizeTitle));

export function listContractFormation(title: string, entries: SalaryGridEntry[], salary = 0) {
  const exact = matchingEntries(entries, title, true);
  const priced = exact.filter(entry => entry.salaries.some(amount => Math.round(amount * 100) === Math.round(salary * 100)));
  const candidates = priced.length ? priced : exact;
  const active = candidates.filter(entry => entry.active);
  const types = new Set((active.length ? active : candidates).map(entry => entry.jobType)
    .filter(type => type === "Universitaire" || type === "Technique"));
  if (types.size === 1) return [...types][0];
  if (universityTitles.has(normalizeTitle(title))) return "Universitaire";
  const family = salaryGroupForPosition(entries, title, salary);
  return family.length && family.every(entry => entry.jobType === "Universitaire") ? "Universitaire" : "Technique";
}

function listTitle(contract: Contract, grid: SalaryGridEntry[]) {
  const title = contractGridTitle(grid, contract.position, contract.gender, contract.salaryNumber);
  if (title) return title.label;
  const raw = stripSuggestionPrefix(contract.position, "position");
  return salaryTitleGrade(raw)?.base ?? raw;
}

/** Refuse a partial or stale export instead of silently omitting a contract. */
export function orderedListContracts(list: ContractList, contracts: Contract[]) {
  if (!list.members.length) throw new Error("Ajoutez des contrats avant d’exporter ce lot.");
  const byId = new Map(contracts.map(contract => [contract.id, contract]));
  if (new Set(list.members.map(member => member.id)).size !== list.members.length) {
    throw new Error("Le lot contient des contrats en double. Actualisez-le avant l’export.");
  }
  return sortedMembers(list.members).map(member => {
    const contract = byId.get(member.id);
    if (!contract || contract.deletedAt || contract.workspaceId !== list.workspaceId) {
      throw new Error("Certains contrats ne sont pas disponibles. Actualisez le lot puis réessayez l’export.");
    }
    if (contract.durationMonths !== list.durationMonths || !Number.isFinite(contract.salaryNumber)
      || contract.salaryNumber !== member.salaryNumber || contract.firstName !== member.firstName
      || contract.lastName !== member.lastName || (contract.nif ?? "") !== member.nif || contract.position !== member.position) {
      throw new Error("Les contrats ont changé. Actualisez le lot puis réessayez l’export.");
    }
    return contract;
  });
}

/** HIC reference layout. Only the current lot supplies personnel and amounts. */
export function createListExcelWorkbook(list: ContractList, contracts: Contract[], institutions: InstitutionSuggestion[], emblem: Uint8Array, salaryGrid: SalaryGridEntry[] = []) {
  const ordered = orderedListContracts(list, contracts);
  const years = [...new Set(ordered.map(getContractFiscalYear))].sort();
  const exercise = years.map(year => year.replace("-", "- ")).join(" / ");
  const departments = new Map<string, string>();
  for (const institution of institutions) {
    const department = normalizeInstitutionLocation(institution).department ?? "";
    for (const label of [institution.label, institution.labelFeminine]) {
      if (label) departments.set(normalizeInstitution(splitInstitutionName(label).name), department);
    }
  }

  const rows: string[] = [];
  function row(style: keyof typeof styles.rows, height: number, values: RowValues = {}) {
    const number = rows.length + 1;
    const cells = styles.rows[style].map((id, col) => cell(letters[col] + number, id, values[letters[col]]));
    rows.push(`<row r="${number}" ht="${height}" customHeight="1">${cells.join("")}</row>`);
  }
  row("top", 21);
  row("top", 34.8);
  row("top", 21);
  row("heading", 20.4, { A: "MINISTERE DE LA SANTE PUBLIQUE ET DE LA POPULATION" });
  row("heading", 20.4, { A: "Tableau résumé de contrat d'Agents Publics" });
  row("heading", 20.4, { A: `EXERCICE ${exercise}` });
  row("budget", 15.6, { A: `CODE BUDGETAIRE:………………………….………………….DISPONIBILITES BUDGETAIRES A LA DATE DE SIGNATURE DU CONTRAT……………………….…………..DATE:………./………./${years[0].slice(2, 4)}` });
  row("spacer", 21);
  row("columns", 27.6, {
    A: "No", B: "NOM", C: "PRENOM", D: "NIF", E: "NINU", F: "TITRE EMPLOI", G: "INSTITUTIONS",
    H: "DEPARTEMENTS", I: "Universitaire/Technique", J: "d'expériences", K: "tâches",
    L: "Début", M: "Fin", N: "Rémunération", O: "CSCCA"
  });

  ordered.forEach((contract, index) => {
    const institution = splitInstitutionName(contract.assignment).name;
    const [start, end] = listContractDates(contract);
    const values: RowValues = {
      A: index + 1, B: formatLastName(contract.lastName), C: formatFirstName(contract.firstName),
      D: contract.nif ?? "", E: contract.ninu ?? "", F: listTitle(contract, salaryGrid), G: institution,
      H: departments.get(normalizeInstitution(institution)) ?? "",
      I: listContractFormation(contract.position, salaryGrid, contract.salaryNumber),
      J: contract.durationMonths === 12 ? "Ancien" : "Nouveau", K: "Doc. En Annexe",
      L: start, M: end, N: Math.round(contract.salaryNumber * 100) / 100
    };
    // The reference reserves two 13.8 pt lines and expands long entries.
    const lines = Math.max(2, ...styles.widths.map((width, col) => {
      const value = values[letters[col]];
      return typeof value === "string" ? Math.ceil(value.length / width) : 0;
    }));
    row("contract", Math.min(409, lines * 138 / 10), values);
  });

  row("total", 15, { M: "TOTAL", N: { formula: `SUM(N${firstContractRow}:N${rows.length})`, value: listTotals(list).monthly } });
  row("gap1", 14.4);
  row("gap2", 14.4);
  row("signature", 14.4, { B: "Dr. Bertrand SINAL", G: "Visa du Controleur Financier" });
  row("minister", 14.5, { B: "Ministre" });

  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${MAIN}" xmlns:r="${REL}">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:O${rows.length}"/>
  <sheetViews><sheetView workbookViewId="0" showGridLines="0" defaultGridColor="1"/></sheetViews>
  <sheetFormatPr defaultColWidth="8.83333" defaultRowHeight="14.4" customHeight="1" outlineLevelRow="0" outlineLevelCol="0"/>
  <cols>${styles.widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" style="1" customWidth="1"/>`).join("")}<col min="16" max="16384" width="8.85156" style="1" customWidth="1"/></cols>
  <sheetData>${rows.join("")}</sheetData>
  <mergeCells count="4"><mergeCell ref="A4:O4"/><mergeCell ref="A5:O5"/><mergeCell ref="A6:O6"/><mergeCell ref="A7:O7"/></mergeCells>
  <pageMargins left="0.25" right="0.25" top="0.25" bottom="0.25" header="0.3" footer="0.3"/>
  <pageSetup firstPageNumber="1" fitToHeight="1" fitToWidth="1" scale="100" useFirstPageNumber="0" orientation="landscape" pageOrder="downThenOver"/>
  <headerFooter><oddFooter>&amp;C&amp;&quot;Helvetica Neue,Regular&quot;&amp;12&amp;K000000&amp;P</oddFooter></headerFooter>
  <drawing r:id="rId1"/>
</worksheet>`;
  return createExcelPackageBlob([
    { name: "[Content_Types].xml", data: `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
      <Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>` },
    { name: "_rels/.rels", data: `<Relationships xmlns="${PACKAGE_REL}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Lot" sheetId="1" r:id="rId1"/></sheets>
      <calcPr calcMode="auto" fullCalcOnLoad="1"/></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<Relationships xmlns="${PACKAGE_REL}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/worksheets/sheet1.xml", data: sheet },
    { name: "xl/styles.xml", data: styles.xml },
    { name: "xl/worksheets/_rels/sheet1.xml.rels", data: `<Relationships xmlns="${PACKAGE_REL}"><Relationship Id="rId1" Type="${REL}/drawing" Target="../drawings/drawing1.xml"/></Relationships>` },
    { name: "xl/drawings/drawing1.xml", data: styles.drawing },
    { name: "xl/drawings/_rels/drawing1.xml.rels", data: `<Relationships xmlns="${PACKAGE_REL}"><Relationship Id="rId1" Type="${REL}/image" Target="../media/emblem.png"/></Relationships>` },
    { name: "xl/media/emblem.png", data: emblem }
  ]);
}
