import salaryGrid from "../salary-grid/salaryGridSeed.json";
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Contract } from "../../data/types";
import {
  buildTemplateVariables,
  getDefaultTemplate,
  loadTemplate,
  renderTemplate
} from "./contractTemplate";
import { setStoredContractStartDates } from "./settingsApi";
import { getContractStartDate } from "../../lib/contractDateFilters";
import { listContractDates } from "../lists/listExcelExport";
import { defaultInstitutionPrepositions } from '../institutions/institutionPrepositions';
import { CONTRACT_DRAFTS_2026, CONTRACT_DRAFT_IDS_2026 } from "../../lib/contractDrafts2026";

const printCss = readFileSync(
  resolve(process.cwd(), "src/styles/print.css"),
  "utf8"
);

const contract: Contract = {
  id: "contract-reference",
  workspaceId: "workspace_default",
  applicantId: null,
  status: "draft",
  gender: "Femme",
  firstName: "Sainte-Mise",
  lastName: "Morquette",
  nif: "007-933-419-5",
  ninu: "1106724896",
  address: "Jeremie",
  position: "Auxiliaire-Infirmière",
  assignment: "l’Hôpital Saint-Antoine de Jeremie",
  salaryNumber: 31900,
  salaryText: "TRENTE ET UN MILLE NEUF CENTS",
  durationMonths: 9,
  createdAt: "2026-01-05T12:00:00.000Z",
  updatedAt: "2026-01-05T12:00:00.000Z"
};

describe("reference contract template", () => {
  it.each([2023, 2024, 2025, 2026, 2027, 2028, 2029])("starts annual contracts on October 1 of fiscal year %s despite legacy overrides", (year) => {
    localStorage.setItem(`contribution_contract_start_dates:${contract.workspaceId}`, JSON.stringify({ 12: "2026-01-12" }));
    const annual = { ...contract, durationMonths: 12, annee_fiscale: `${year}-${year + 1}` };
    expect(getContractStartDate(annual)).toEqual(new Date(year, 9, 1));
    const variables = buildTemplateVariables(annual);
    expect(variables.date_debut).toBe(`01 Octobre ${year}`);
    expect(variables.created_date_long).toBe(`01 Octobre ${year}`);
    expect(listContractDates(annual)[0]).toBe((Date.UTC(year, 9, 1) - Date.UTC(1899, 11, 30)) / 86_400_000);
  });

  it("renders the salary from the numeric amount even when legacy text is missing or stale", () => {
    for (const salaryText of ["", "ANCIEN MONTANT"]) {
      const variables = buildTemplateVariables({ ...contract, salaryNumber: 45000.25, salaryText });
      expect(variables.salary_text).toBe("QUARANTE CINQ MILLE ET VINGT CINQ CENTIMES");
      expect(renderTemplate(getDefaultTemplate("contract").html, variables)).toContain(variables.salary_text);
    }
  });
  it("uses the grid for feminine and masculine titles in documents", () => {
    expect(buildTemplateVariables({...contract, position: "Pharmacien", gender: "Femme"}, salaryGrid).position).toBe("Pharmacienne");
    expect(buildTemplateVariables({...contract, position: "Pharmacienne", gender: "Homme"}, salaryGrid).position).toBe("Pharmacien");
  });
  it("keeps salary grades in the grid but omits their numbers in contracts", () => {
    const numbered = buildTemplateVariables({...contract, position: "Secrétaire de Direction 1"}, salaryGrid);
    expect(numbered.position).toBe("Secrétaire de Direction");
    expect(numbered.position_prefixed).not.toMatch(/\b1\b/);
    const html = renderTemplate(getDefaultTemplate("contract").html, numbered);
    expect(html).toContain("Secrétaire de Direction");
    expect(html).not.toContain("Secrétaire de Direction 1");
    expect(buildTemplateVariables({...contract, position: "Économiste S.3"}, salaryGrid).position).toBe("Économiste Senior");
  });
  it.each(["Homme", "Femme"] as const)("includes the selected level in the appointment clause of every draft for %s", gender => {
    const grid = salaryGrid.map(entry => ({ ...entry, showLevelInContract: entry.masculine === "Opérateur informatique 3" }));
    const employee = { ...contract, gender, position: "Opér. Inf. 3", salaryNumber: 28700 };
    const variables = buildTemplateVariables(employee, grid);
    const title = gender === "Femme" ? "Opératrice informatique III" : "Opérateur informatique III";
    expect(variables.position).toBe(title);
    for (const draft of [getDefaultTemplate("contract"), ...CONTRACT_DRAFTS_2026]) {
      const html = renderTemplate(draft.html, variables);
      const document = new DOMParser().parseFromString(html, "text/html");
      expect(document.body.textContent).toContain(`à titre d'${title}`);
      expect(document.querySelectorAll(".contract-sheet")).toHaveLength(4);
    }
    const hidden = buildTemplateVariables({ ...employee, position: "Opérateur informatique 2", salaryNumber: 35100 }, grid);
    expect(hidden.position).toBe(gender === "Femme" ? "Opératrice informatique" : "Opérateur informatique");
    const cabinet = CONTRACT_DRAFTS_2026.find(draft => draft.id === CONTRACT_DRAFT_IDS_2026.cabinet)!;
    const rendered = renderTemplate(cabinet.html, hidden);
    expect(rendered).toContain(`à titre <strong>d&#39;${hidden.position}</strong>, au sein du Ministère`);
    expect(rendered).toContain("administration centrale de l’État");
    expect(rendered).toContain("nombre de membres de cabinet");
    expect(rendered).not.toMatch(/(?:Le|au) contractant\b/);
    expect(rendered).toContain(`(Gdes <strong>${hidden.salary_number}</strong>)`);
    expect(rendered).toContain('data-page="1" style="--contract-leading: 15.5pt"');
    expect(rendered).toContain(gender === "Femme" ? "les gérer avec diligence et prudence." : "les gérer en bon père de famille.");
  });
  beforeEach(() => {
    localStorage.clear();
  });

  it("defines the four fixed reference pages and their exact transitions", () => {
    const template = getDefaultTemplate("contract");

    expect(template.html.match(/class="contract-sheet/g)).toHaveLength(4);
    expect(template.html).toContain('data-page="1"');
    expect(template.html).toContain('data-page="4"');
    expect(template.html).toMatch(/data-page="2">\s*<p>\{\{Elle_Il\}\} fournira/);
    expect(template.html).toMatch(/data-page="3">\s*<p><strong>Article 10/);
    expect(template.html).toMatch(/data-page="4">\s*<p><strong>Article 17/);
    expect(template.css).toContain("width: 8.5in");
    expect(template.css).toContain("height: 11in");
    expect(template.css).toContain("height: 10.99in !important");
    expect(template.css).toContain("max-height: 10.99in !important");
    expect(template.css).toContain("break-before: page");
    expect(template.css).not.toContain("break-after: page");
    expect(template.css).toContain("padding: 53.4pt 72pt 49pt");
    expect(template.css).toContain("p.contract-title");
    expect(template.css).toContain('.contract-sheet[data-page="3"] p');
    expect(template.css).toContain("margin-bottom: 7.4pt");
    expect(template.css).toContain("width: max-content");
    expect(template.css).toContain("white-space: nowrap");
  });

  it("flattens the application layout before paginating contract sheets", () => {
    expect(printCss).toMatch(/\.app-shell[\s\S]*display: block !important/);
    expect(printCss).toContain(".app-content,");
    expect(printCss).toContain(".contract-document + .contract-document");
    expect(printCss).toContain("break-before: page !important");
    expect(printCss).toContain("white-space: nowrap !important");
  });

  it("renders dates and duration in the same presentation as the reference", () => {
    const template = getDefaultTemplate("contract");
    const variables = buildTemplateVariables(contract);
    const html = renderTemplate(template.html, variables);

    expect(variables.duration_months_padded).toBe("09");
    expect(variables.created_date_long).toBe("05 Janvier 2026");
    expect(variables.position).toBe("Auxiliaire-Infirmière");
    expect(variables.position_prefixed).toBe("d'Auxiliaire-Infirmière");
    expect(variables.assignment).toBe("l’Hôpital Saint-Antoine de Jeremie");
    expect(variables.assignment_prefixed).toBe("à l’Hôpital Saint-Antoine de Jeremie");
    expect(variables.address_prefixed).toBe("à Jeremie");
    expect(html).toContain("Sainte-Mise MORQUETTE");
    expect(html).toContain(
      "à titre <strong>d'Auxiliaire-Infirmière à l’Hôpital Saint-Antoine de Jeremie</strong>"
    );
    expect(html).toContain("demeurant et domicilié à Jeremie");
    expect(html).not.toMatch(/\bà\s+à\b/i);
    expect(html).not.toMatch(/\bde\s+d['’]/i);
    expect(html).toContain("(09) mois");
    expect(html).not.toMatch(/\{\{[^}]+\}\}/);
  });

  it("uses the contract fiscal year for dates on pages 3 and 4", () => {
    const variables = buildTemplateVariables({
      ...contract,
      createdAt: "2026-01-05T12:00:00.000Z",
      annee_fiscale: "2024-2025"
    });

    expect(variables.date_debut).toBe("06 Janvier 2025");
    expect(variables.date_fin).toBe("30 Septembre 2025");
    expect(variables.fiscal_year).toBe("2024-2025");
  });

  it("removes prefixes already stored in contract values before applying them once", () => {
    localStorage.setItem(
      "contribution_suggestions_db",
      JSON.stringify({
        positions: [
          { id: "p1", label: "Infirmière", prefix: "d’", salaries: [45_000], order: 0 }
        ],
        institutions: [
          { id: "i1", label: "Hôpital Saint-Antoine", prefix: "à l’", addressKeywords: [], order: 0 }
        ],
        addresses: [
          { id: "a1", label: "Jeremie", prefix: "à", order: 0 }
        ]
      })
    );

    const variables = buildTemplateVariables({
      ...contract,
      position: "d'Infirmière",
      assignment: "à l’Hôpital Saint-Antoine",
      address: "à Jérémie"
    });
    const html = renderTemplate(getDefaultTemplate("contract").html, variables);

    expect(variables.position).toBe("Infirmière");
    expect(variables.position_prefixed).toBe("d’Infirmière");
    expect(variables.assignment).toBe("Hôpital Saint-Antoine");
    expect(variables.assignment_prefixed).toBe("à l’Hôpital Saint-Antoine");
    expect(variables.address).toBe("Jérémie");
    expect(variables.address_prefixed).toBe("à Jérémie");
    expect(html).not.toMatch(/\bà\s+à\b/i);
    expect(html).not.toMatch(/\bde\s+d['’]/i);
  });

  it("migrates the old saved contract sentence to contextual grammar variables", () => {
    localStorage.setItem(
      "contribution_contract_template",
      JSON.stringify({
        html: "<p>demeurant et domicilié à {{address}}</p><p>à titre de <strong>{{position}} à {{assignment}}</strong></p>",
        css: ""
      })
    );

    const template = loadTemplate();

    expect(template.html).toContain("domicilié {{address_prefixed}}");
    expect(template.html).toContain(
      "à titre <strong>{{position_prefixed}} {{assignment_prefixed}}</strong>"
    );
  });

  it.each([
    '<p>Affecté à {{assignment}}</p>',
    '<p>Affecté &agrave;&nbsp;<strong>{{assignment}}</strong></p>',
    '<p><span>Affecté &#224; </span><strong><span>{{assignment}}</span></strong></p>'
  ])("corrects the institution preposition in a saved formatted model: %s", (html) => {
    localStorage.setItem("contribution_contract_template", JSON.stringify({ html, css: "p { color: black; }" }));
    const template = loadTemplate();
    const variables = buildTemplateVariables({...contract, assignment: "Dépatement Sanitaire du Sud"});
    expect(variables.assignment_prefixed).toBe("au Dépatement Sanitaire du Sud");
    const document = new DOMParser().parseFromString(renderTemplate(template.html, variables), "text/html");
    expect(document.body.textContent).toBe("Affecté au Dépatement Sanitaire du Sud");
    expect(template.css).toBe("p { color: black; }");
    expect(loadTemplate().html).toBe(template.html);
  });

  it("uses the shared family rule for all matching contracts", () => {
    const rules=defaultInstitutionPrepositions().map(rule => rule.family==='department' ? {...rule,prefix:'au sein du'} : rule);
    for (const assignment of ['Département Sanitaire du Sud','Département Sanitaire des Nippes']) {
      const variables=buildTemplateVariables({...contract,assignment},[],[],rules);
      expect(variables.assignment_prefixed).toBe(`au sein du ${assignment}`);
      expect(renderTemplate(getDefaultTemplate('contract').html,variables)).toContain(`au sein du ${assignment}`);
    }
  });

  it("uses the configured duration date for the start and signature", () => {
    setStoredContractStartDates(contract.workspaceId, { 9: "2026-01-12" });

    const template = getDefaultTemplate("contract");
    const variables = buildTemplateVariables(contract);
    const html = renderTemplate(template.html, variables);

    expect(variables.date_debut).toBe("12 Janvier 2026");
    expect(variables.created_date_long).toBe("12 Janvier 2026");
    expect(html).toContain("débutant le <strong>12 Janvier 2026</strong>");
    expect(html).toContain(
      "Fait à Port-au-Prince, en triple original, <strong>le 12 Janvier 2026</strong>"
    );
  });

  it("removes the legacy workspace marker from saved templates", () => {
    const html = renderTemplate(
      '<header><h1>Document</h1><div class="draft-badge">{{workspace_name}}</div></header>',
      {}
    );

    expect(html).toBe("<header><h1>Document</h1></header>");
  });
});
