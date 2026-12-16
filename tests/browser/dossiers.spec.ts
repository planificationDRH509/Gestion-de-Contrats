import { expect, test, type Page } from "@playwright/test";
import { getFiscalYearForDate } from "../../src/lib/contractDateFilters";
import { LEGACY_MINISTER } from "../../src/lib/ministers";
import { LEGACY_DRAFT } from "../../src/lib/drafts";

const url = "http://127.0.0.1:5179/app/dossiers";
const workspaceId = "workspace_default";
const fixtures = [
  ["art", "Artibonite · Nouveau draft", "#4059ce"],
  ["west", "Renouvellement Ouest", "#087b71"],
  ["central", "Administration centrale", "#c9742f"],
  ["nord", "Direction du Nord", "#8257cc"],
  ["south", "Santé · Grand’Anse", "#3577ba"],
  ["personnel", "Personnel contractuel", "#c55772"],
  ["class", "Clôturé en 2020", "#8257cc"]
];

async function setup(page: Page, role = "admin", extraFolders = 0) {
  const actor = { id: "dossier-ui-test", workspaceId, username: "test", name: "Marie Jean", role, taskSessionToken: "fixture" };
  const folders = fixtures.map(([id,name,color], i) => ({
    id, workspaceId, name, color, status: id === "class" ? "classified" : "active", priority:"normal",
    createdBy:i%2?"other":actor.id, createdAt:"2019-12-10", updatedAt:"2020-01-0"+(7-i), deadlineDate:"2027-01-18"
  }));
  const people = ["Joëlle Léger", "Gabriel François", "Arthur Michel", "Anna Benoît", "Carine Roux", "Patrick Petit", "Marie Jean", "Eddy Pierre"];
  const contracts = folders.flatMap((folder, n) => people.slice(0,n===3?8:5).map((person,i) => ({
    id: folder.id+i, workspaceId, createdBy:actor.id, dossierId:folder.id, firstName:person.split(" ")[0], lastName:person.split(" ")[1],
    createdAt:"2026-09-0"+(9-i), updatedAt:"2026-10-05", nif:String(1234567800+n*10+i),
    position:["Secrétaire","Technicien","Archiviste","Réceptionniste","Comptable","Chauffeur","Comptable","Agent"][i],
    status:i%3===2?"correction":i%2?"imprime":"final", salaryNumber:32000, durationMonths:6, annee_fiscale:getFiscalYearForDate(new Date())
  })));
  for (let i = 1; i <= extraFolders; i++) {
    folders.push({ ...folders[1], id: "extra-" + i, name: "Service régional " + i, updatedAt: "2019-12-11" });
  }
  await page.addInitScript(({actor,folders,contracts}) => {
    Object.defineProperty(navigator, "onLine", { get: () => false });
    localStorage.setItem("contribution_auth", JSON.stringify(actor));
    localStorage.setItem("contribution_last_activity", String(Date.now()));
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("contribution_local_db", JSON.stringify({dossiers:folders,contracts}));
      sessionStorage.setItem("seeded","1");
    }
  }, {actor,folders,contracts});
  await page.route("**/*.supabase.co/**", route => route.abort("internetdisconnected"));
  await page.goto(url);
  await expect(page.getByRole("heading", { name:"Dossiers", exact:true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mes dossiers", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".dx-row")).toHaveCount(3);
  await expect(page.locator(".dx-detail, .dc-panel")).toHaveCount(0);
  await page.getByRole("button", { name: "Tous les dossiers", exact: true }).click();
}

const open = (page: Page, name: string) => page.getByRole("button",{name:"Ouvrir "+name,exact:true}).click();
const fits = async (page: Page) => {
  const bad = await page.locator(".dx-page, .dx-tools, .dx-creator, .dx-creator button, .dx-split, .dx-overview, .dx-favorites, .dx-rows, .dx-detail, .dx-book, .dx-totals, .dc-panel, .dossiers-dialog").evaluateAll(nodes =>
    nodes.filter(node => node.scrollWidth > node.clientWidth + 2).map(node => node.className));
  expect(bad).toEqual([]);
};

test("shared view, persistent personal stars, global search and two-pane layout", async ({page}, info) => {
  await page.setViewportSize({width:1440,height:940});
  await setup(page);
  await expect(page.locator(".dx-row")).toHaveCount(6);
  const book = page.locator(".dx-book");
  await book.getByLabel("Ajouter aux favoris · Artibonite", {exact:false}).click();
  await book.getByLabel("Ajouter aux favoris · Renouvellement", {exact:false}).click();
  await expect(page.locator(".dx-detail, .dc-panel")).toHaveCount(0);
  const fullWidth = await page.locator(".dx-tools").evaluate(node => node.clientWidth);
  expect(await book.evaluate(node => node.clientWidth)).toBe(fullWidth);
  for (const selector of [".dx-case", ".dx-row"]) {
    const tops = await book.locator(selector).evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
    expect(tops[1]).toBe(tops[0]);
  }
  await page.mouse.move(0, 0);
  await page.screenshot({path:info.outputPath("overview.png"),animations:"disabled"});
  await open(page,"Direction du Nord");
  expect(await book.evaluate(node => node.clientWidth)).toBeLessThan(fullWidth / 2);
  await expect(page.locator(".dx-summary h2")).toHaveText("Direction du Nord");
  await expect(page.locator(".dc-rows li")).toHaveCount(6);
  await page.reload();
  await expect(page.locator(".dx-case")).toHaveCount(2);
  await expect(page.locator(".dx-case .dx-open").first()).toHaveCSS("background-image", /linear-gradient/);
  await expect(page.locator(".dx-summary h2")).toHaveText("Direction du Nord");
  await expect(page.locator(".dc-rows li")).toHaveCount(6);
  await page.screenshot({path:info.outputPath("desktop.png")});
  await page.getByLabel("Filtrer les contrats").selectOption("remaining");
  await expect(page.locator(".dc-rows li")).toHaveCount(2);
  await open(page,"Renouvellement Ouest");
  await expect(page.getByLabel("Filtrer les contrats")).toHaveValue("all");
  await page.getByRole("searchbox",{name:"Rechercher un dossier"}).fill("cloture");
  await expect(book.getByText("Clôturé en 2020")).toBeVisible();
  await expect(page.locator(".dx-detail, .dc-panel")).toHaveCount(0);
  await open(page,"Clôturé en 2020");
  await expect(page.locator(".dx-summary")).toContainText("Classé");
  await expect(page.getByRole("button",{name:"Rouvrir"})).toBeVisible();
  await page.getByRole("button",{name:"Fermer le dossier"}).click();
  await expect(page.locator(".dx-detail, .dc-panel")).toHaveCount(0);
  expect(await book.evaluate(node => node.clientWidth)).toBe(fullWidth);
  await expect(page.getByRole("searchbox",{name:"Rechercher un dossier"})).toHaveValue("cloture");
  await page.getByRole("button",{name:/En cours/}).click();
  for (const width of [1280,1024,970,820,768,681,561,560,390,360,320]) {
    await page.setViewportSize({width,height:860});
    await expect(book).toBeVisible();
    await fits(page);
    if (width<=960) await expect.poll(() => page.locator(".sidebar-label:visible").evaluateAll(labels =>
      labels.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent)), { message:"Navigation à "+width+" px" }).toEqual([]);
    if (width===390 || width===970) await page.screenshot({path:info.outputPath("list-"+width+".png"),animations:"disabled"});
  }
  await open(page,"Direction du Nord");
  await expect(book).toHaveCount(0);
  await page.getByLabel("Dossier suivant").click();
  await expect(page.locator(".dx-summary h2")).toHaveText("Santé · Grand’Anse");
  await fits(page);
  await page.getByLabel("Dossier précédent").click();
  await expect(page.locator(".dx-summary h2")).toHaveText("Direction du Nord");
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:info.outputPath("mobile-detail.png")});
  await page.getByRole("button",{name:"Dossiers",exact:true}).click();
  await expect(book).toBeVisible();
});

test("opens the full Contracts list filtered to the current folder on every visit", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await setup(page);
  await open(page, "Direction du Nord");
  const view = page.getByRole("button", { name: "Voir dans Contrats" });
  const add = page.getByRole("button", { name: "Ajouter des contrats" });
  const chip = page.getByTitle("Retirer le filtre dossier");
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 940 });
    await expect(view).toBeVisible();
    if (width <= 760) {
      await expect(add).toHaveCount(0);
      await fits(page);
      continue;
    }
    await expect(add).toBeVisible();
    const viewBox = (await view.boundingBox())!;
    const addBox = (await add.boundingBox())!;
    expect(viewBox.y).toBe(addBox.y);
    expect(addBox.x - viewBox.x - viewBox.width).toBeLessThan(12);
    await fits(page);
  }
  await page.setViewportSize({ width: 1440, height: 940 });
  await view.click();
  await expect(page).toHaveURL(/\/app\/contrats$/);
  await expect(chip).toContainText("Direction du Nord");
  await expect(page.locator(".contracts-row")).toHaveCount(8);
  await expect(page.locator(".contracts-row .dossier-badge.active")).toHaveCount(8);
  await page.screenshot({path:info.outputPath("filtered-contracts.png"),animations:"disabled"});
  await chip.click();
  await expect(chip).toHaveCount(0);
  await page.getByRole("searchbox", {name: "Rechercher par nom, NIF ou NINU"}).fill("Michel");
  await page.reload();
  await expect(page.getByRole("searchbox", {name: "Rechercher par nom, NIF ou NINU"})).toHaveValue("Michel");
  await expect(chip).toHaveCount(0);
  await page.goBack();
  await expect(page.locator(".dx-summary h2")).toHaveText("Direction du Nord");
  await view.click();
  await expect(chip).toContainText("Direction du Nord");
  await expect(page.locator(".contracts-row")).toHaveCount(8);
});

test("opens a folder far down the full list and returns to its position", async ({ page }) => {
  await page.setViewportSize({width:1280,height:720});
  await setup(page, "admin", 60);
  const last = page.getByRole("button", {name:"Ouvrir Service régional 60",exact:true});
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await last.click();
  await expect(page.locator(".dx-summary h2")).toHaveText("Service régional 60");
  await expect(page.locator(".dx-summary")).toBeInViewport();
  await expect(last).toBeInViewport();
  await page.getByRole("button", {name:"Fermer le dossier"}).click();
  await expect(page.locator(".dx-detail, .dc-panel")).toHaveCount(0);
  await expect(last).toBeInViewport();
});

test("filters favorites, details and counts by creator offline and remembers the choice", async ({page}, info) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  await setup(page);
  const filter = page.getByRole("group", { name: "Filtrer par créateur" });
  const mine = filter.getByRole("button", { name: "Mes dossiers" });
  const all = filter.getByRole("button", { name: "Tous les dossiers" });
  const byUser = filter.getByRole("button", { name: "Par utilisateur" });
  const dialog = page.getByRole("dialog", { name: "Créateur du dossier" });
  const book = page.locator(".dx-book");
  const counts = (active: number, classified: number) =>
    expect(page.locator(".dx-tabs button span")).toHaveText([String(active), String(classified)]);
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await book.getByLabel(/Ajouter aux favoris · Artibonite/).click();
  await book.getByLabel(/Ajouter aux favoris · Renouvellement/).click();
  await open(page, "Direction du Nord");
  await mine.click();
  await expect(mine).toHaveAttribute("aria-pressed", "true");
  await counts(3, 1);
  await expect(page.locator(".dx-detail, .dc-panel")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("mine-desktop.png"), animations: "disabled" });
  await expect(book.locator(".dx-case")).toHaveText([/Artibonite/]);
  await expect(book.locator(".dx-row")).toHaveCount(2);
  await open(page, "Artibonite · Nouveau draft");
  await expect(page.locator(".dx-summary h2")).toContainText("Artibonite");
  await expect(page.locator(".dc-rows li")).toHaveCount(5);
  await fits(page);
  await page.getByRole("button", { name: "Fermer le dossier" }).click();

  await page.setViewportSize({ width: 320, height: 640 });
  await page.screenshot({ path: info.outputPath("mine-mobile.png"), animations: "disabled" });
  await byUser.click();
  await expect(dialog.getByRole("button", { name: /Marie Jean/ })).toBeVisible();
  const other = dialog.getByRole("button", { name: /^Utilisateur\s+/i });
  await expect(other).toBeVisible();
  await fits(page);
  await page.screenshot({ path: info.outputPath("mobile-creator.png"), animations: "disabled" });
  await other.click();
  await expect(byUser).toHaveAttribute("aria-pressed", "true");
  await expect(byUser).toContainText("Utilisateur");
  await page.reload();
  await expect(byUser).toHaveAttribute("aria-pressed", "true");
  await expect(byUser).toContainText("Utilisateur");
  await counts(3, 0);
  await expect(book.locator(".dx-case")).toHaveText([/Renouvellement Ouest/]);
  await expect(book.locator(".dx-row")).toHaveText([/Direction du Nord/, /Personnel contractuel/]);
  await fits(page);
  await open(page,"Direction du Nord");
  await expect(page.locator(".dx-summary h2")).toHaveText("Direction du Nord");
  await expect(filter.getByRole("button")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("by-user-mobile.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Dossiers", exact: true }).click();
  await expect(mine).toBeVisible();
  await expect(byUser).toBeVisible();
  await expect(all).toBeVisible();
  await fits(page);
  await all.click();
  await page.reload();
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await counts(6, 1);
  await expect(book.locator(".dx-case")).toHaveCount(2);
  await fits(page);
});

test("creates contracts in the new folder from the form and spreadsheet without reusing other drafts", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.addInitScript(({ minister, draft }) => {
    localStorage.setItem("contribution_ministers_v1:supabase", JSON.stringify({ ministers: [minister], currentMinisterId: minister.id }));
    localStorage.setItem("contribution_drafts_v1:supabase", JSON.stringify({ drafts: [draft], currentDraftId: draft.id }));
  }, { minister: LEGACY_MINISTER, draft: LEGACY_DRAFT });
  await setup(page);
  const formKey = "contract_unsaved_draft:form:workspace_default:dossier-ui-test:new:default";
  const sheetKey = "contract_unsaved_draft:spreadsheet:workspace_default:dossier-ui-test";
  await page.evaluate(({ formKey, sheetKey }) => {
    localStorage.setItem(formKey, JSON.stringify({ value: { firstName: "Autre saisie", dossierId: "west" } }));
    localStorage.setItem(sheetKey + ":preferences", JSON.stringify({ value: {
      useDefaultDossier: true, defaultDossierId: "west", useDefaultDuration: true, defaultDuration: 11
    } }));
  }, { formKey, sheetKey });
  await page.getByRole("button", { name: "Nouveau dossier" }).click();
  const dialog = page.getByRole("dialog");
  const name = "Direction départementale de la santé du Sud";
  await dialog.getByLabel("Nom du dossier").fill(name);
  await dialog.getByLabel("Émeraude").check();
  await dialog.getByText("Options avancées").click();
  await dialog.getByLabel("Durée par défaut (mois)").fill("7");
  await dialog.getByRole("button", { name: "Créer le dossier" }).click();
  await expect(page.locator(".dx-summary h2")).toHaveText(name);
  const folderUrl = page.url();
  const id = new URL(folderUrl).searchParams.get("dossier")!;
  expect(id).toBeTruthy();
  await page.getByRole("region", { name: "Contrats du dossier" }).getByRole("link", { name: "Nouveau contrat" }).click();
  const banner = page.getByRole("status", { name: "Dossier de création" });
  await expect(banner).toHaveText(name);
  await expect(page.getByLabel("Dossier facultatif")).toHaveValue(id);
  const form = page.locator(".contract-quick-form");
  await expect(form.locator('[name="firstName"]')).toHaveValue("");
  await expect(form.locator('[name="durationMonths"]')).toHaveValue("7");
  await page.screenshot({ path: info.outputPath("form.png"), animations: "disabled" });
  await page.setViewportSize({ width: 768, height: 844 });
  await expect(banner).toBeInViewport();
  await page.screenshot({ path: info.outputPath("form-tablet.png"), animations: "disabled" });
  await page.setViewportSize({ width: 1440, height: 920 });
  await form.locator('[name="nif"]').fill("2223334445");
  await form.locator('[name="firstName"]').fill("Anne");
  await form.locator('[name="lastName"]').fill("Paul");
  await form.getByRole("radio", { name: /Femme/ }).click();
  await form.locator('[name="address"]').fill("Delmas");
  await form.locator('[name="position"]').fill("Analyste");
  await form.locator('[name="assignment"]').fill("Direction");
  await form.locator('[name="salaryNumber"]').fill("35000");
  await form.locator('[name="durationMonths"]').fill("9");
  await form.getByRole("button", { name: /Aperçu/ }).click();
  await page.getByRole("button", { name: /Modifier/ }).click();
  await expect(banner).toHaveText(name);
  await expect(form.locator('[name="durationMonths"]')).toHaveValue("9");
  await form.locator('[type="submit"]').click();
  await expect(form.locator('[name="firstName"]')).toHaveValue("");
  await expect(form.locator('[name="durationMonths"]')).toHaveValue("7");
  await expect(page.getByLabel("Dossier facultatif")).toHaveValue(id);
  await page.getByRole("button", { name: /Tableur/ }).click();
  await expect(banner).toHaveText(name);
  const recent = page.locator("#sheet-recent-contracts .contracts-sheet-row-shell");
  await expect(recent).toHaveCount(1);
  const duration = page.locator('.contracts-sheet-row-new [data-sheet-col="9"]').first();
  await expect(duration).toHaveValue("7");
  await page.screenshot({ path: info.outputPath("sheet.png"), animations: "disabled" });
  await page.getByRole("button", { name: "Agrandir le tableur" }).click();
  await expect(banner).toBeInViewport();
  await page.screenshot({ path: info.outputPath("sheet-fullscreen.png"), animations: "disabled" });
  await page.locator('.contracts-sheet-row-new [data-sheet-col="0"]').first().evaluate(el => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", [
      ["1234567890", "Lise", "Charles", "F", "", "Delmas", "Comptable", "Direction", "35000"],
      ["9876543210", "Marc", "Jean", "M", "", "Delmas", "Analyste", "Direction", "35000", "5"]
    ].map(row => row.join("\t")).join("\n"));
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
  });
  await page.getByRole("button", { name: /Enregistrer les lignes collées/ }).click();
  await expect(recent).toHaveCount(3);
  expect(await recent.evaluateAll(rows => Object.fromEntries(rows.map(row => [
    row.querySelector<HTMLTextAreaElement>('[data-sheet-col="1"]')!.value,
    row.querySelector<HTMLInputElement>('[data-sheet-col="9"]')!.value
  ])))).toEqual({ Anne: "9", Lise: "7", Marc: "5" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Formulaire/ }).click();
  await expect(page.getByLabel("Dossier facultatif")).toHaveValue(id);
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).value.firstName, formKey)).toBe("Autre saisie");
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!).value.defaultDossierId, sheetKey + ":preferences")).toBe("west");
  await page.goto(folderUrl);
  await expect(page.locator(".dc-rows li")).toHaveCount(3);
  for (const firstName of ["Anne", "Lise", "Marc"]) await expect(page.locator(".dc-rows")).toContainText(firstName);
  await open(page, "Renouvellement Ouest");
  await expect(page.locator(".dc-rows li")).toHaveCount(5);
});

test("manually closing and reopening a dossier preserves its contracts", async ({page}) => {
  await setup(page);
  await open(page,"Direction du Nord");
  await page.getByRole("button",{name:"Actions du dossier"}).click();
  await page.getByRole("button",{name:"Classer",exact:true}).click();
  await expect(page.locator(".dx-summary")).toContainText("Classé");
  await page.reload();
  await expect(page.locator(".dx-totals")).toContainText("8Contrats");
  await expect(page.locator(".dc-rows input")).toHaveCount(0);
  await page.getByRole("button",{name:"Rouvrir",exact:true}).click();
  await expect(page.locator(".dx-summary")).toContainText("En cours");
  await expect(page.locator(".dx-totals")).toContainText("8Contrats");
  await expect(page.locator(".dc-rows")).toContainText("Joëlle Léger");
});

test("creates nested folders offline, keeps the original assignments, and moves only an explicit selection", async ({page},info) => {
  await page.setViewportSize({width:1440,height:1060});
  await setup(page);
  await page.locator(".dx-book").getByLabel("Ajouter aux favoris · Artibonite", {exact:false}).click();
  await page.locator(".dx-book").getByLabel("Ajouter aux favoris · Renouvellement", {exact:false}).click();
  await open(page,"Direction du Nord");
  await expect(page.locator(".dx-totals")).toContainText("8Contrats");
  for (const name of ["Pôle médical","Cap-Haïtien"]) {
    await page.getByRole("button",{name:"Nouveau sous-dossier"}).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Nom du dossier")).toBeFocused();
    await dialog.getByLabel("Nom du dossier").fill(name);
    await dialog.getByLabel("Émeraude").check();
    await dialog.getByRole("button",{name:"Créer le sous-dossier"}).click();
    await expect(page.locator(".dx-summary h2")).toHaveText(name);
    await expect(page.locator(".dc-empty")).toHaveText("Aucun contrat");
  }
  await page.reload();
  const path = page.getByRole("navigation",{name:"Dossiers parents"});
  await expect(path).toContainText("Pôle médical");
  await path.getByRole("button",{name:"Direction du Nord"}).click();
  await expect(page.locator(".dx-totals")).toContainText("8Contrats");
  await expect(page.locator(".dc-rows li")).toHaveCount(6);
  await expect(page.locator(".dx-children")).toContainText("Pôle médical");
  await page.screenshot({path:info.outputPath("hierarchy.png")});
  const actions = page.getByRole("button",{name:"Actions du dossier"});
  await actions.click();
  await expect(page.getByRole("button",{name:"Supprimer le dossier"})).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(actions).toBeFocused();
  await page.locator(".dc-panel input[type=checkbox]").first().check();
  await page.getByRole("button",{name:"Page suivante"}).click();
  await page.locator(".dc-panel input[type=checkbox]").first().check();
  await page.getByRole("button",{name:"Déplacer",exact:true}).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").fill("cap-haitien");
  await dialog.getByRole("button",{name:/Direction du Nord \/ Pôle médical \/ Cap-Haïtien/}).click();
  await expect(page.locator(".dx-totals")).toContainText("6Contrats");
  await open(page,"Direction du Nord / Pôle médical / Cap-Haïtien");
  await expect(page.locator(".dc-rows li")).toHaveCount(2);
  await page.reload();
  await expect(page.locator(".dc-rows li")).toHaveCount(2);
  await expect(page.locator(".dc-rows")).toContainText("Joëlle Léger");
  await expect(page.locator(".dc-rows")).toContainText("Marie Jean");
  await page.getByRole("button", {name:"Voir dans Contrats"}).click();
  await expect(page.getByTitle("Retirer le filtre dossier")).toContainText("Direction du Nord / Pôle médical / Cap-Haïtien");
  await expect(page.locator(".contracts-row")).toHaveCount(2);
});

test("reader can navigate without editing, even on a phone", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await setup(page,"reader");
  await expect(page.getByRole("button",{name:"Nouveau dossier"})).toHaveCount(0);
  await open(page,"Direction du Nord");
  await expect(page.locator(".dc-rows li")).toHaveCount(6);
  await expect(page.locator(".dc-rows input,.dx-actions [aria-label='Nouveau sous-dossier']")).toHaveCount(0);
  await page.getByLabel("Détails du dossier").click();
  await expect(page.getByRole("button",{name:"Modifier",exact:true})).toHaveCount(0);
  await fits(page);
  await page.keyboard.press("Escape");
  await page.getByRole("button", {name:"Voir dans Contrats"}).click();
  await expect(page.getByTitle("Retirer le filtre dossier")).toContainText("Direction du Nord");
  await expect(page.locator(".contracts-row")).toHaveCount(8);
});

test.describe("touch", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1024, height: 844 } });
  test("opens a favorite, creates a child and navigates back to the parent", async ({ page }, info) => {
    await setup(page);
    const book = page.locator(".dx-book");
    await book.getByLabel("Ajouter aux favoris · Artibonite", { exact: false }).tap();
    await book.getByLabel("Ajouter aux favoris · Renouvellement", { exact: false }).tap();
    await expect(book.locator(".dx-case")).toHaveCount(2);
    await fits(page);
    await page.screenshot({ path: info.outputPath("touch.png"), animations: "disabled" });
    await book.getByRole("button", { name: "Ouvrir Renouvellement Ouest" }).tap();
    await page.getByRole("button", { name: "Nouveau sous-dossier" }).tap();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Nom du dossier").fill("Équipe 1");
    await dialog.getByRole("button", { name: "Créer le sous-dossier" }).tap();
    await expect(dialog).toBeHidden();
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(page.locator(".dx-star,.dc-create")).toHaveCount(0);
    await fits(page);
    await expect(page.locator(".dx-summary h2")).toHaveText("Équipe 1");
    await page.getByRole("navigation", { name: "Dossiers parents" }).getByRole("button").tap();
    await expect(page.locator(".dx-children")).toContainText("Équipe 1");
    await expect(page.locator(".dc-rows li")).toHaveCount(5);
    await fits(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: info.outputPath("touch-subfolder.png"), animations: "disabled" });
  });
});

test.describe("feuilles de route", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1024, height: 844 } });
  test("mobile capture, gallery, reload and read-only desktop details", async ({ page }, info) => {
    await setup(page, "agent");
    await expect(page.locator(".dx-roadmap")).toHaveCount(0);
    await page.getByLabel("Ajouter aux favoris · Artibonite", { exact: false }).tap();
    await page.setViewportSize({ width: 390, height: 844 });
    const button = page.getByRole("button", { name: "Feuille de route · Artibonite · Nouveau draft" });
    const dialog = page.getByRole("dialog");
    const saved = (count: number) => expect(button).toHaveText(String(count));
    await expect(button).toBeVisible();
    await fits(page);
    await page.screenshot({path:info.outputPath("roadmap-list.png"), animations:"disabled"});
    await button.tap();
    await expect(page.locator(".dx-detail")).toHaveCount(0);
    await expect(dialog.getByRole("heading")).toHaveText("Feuille de route");
    await expect(dialog.locator("input[capture=environment]")).toHaveAttribute("accept", "image/*");
    await expect(dialog.locator("input[multiple]")).toHaveCount(1);
    const files = (await page.evaluate(() => [1,2,3].map(n => {
      const canvas = document.createElement("canvas");
      canvas.width = 600; canvas.height = 840;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#fff";
      context.fillRect(0,0,600,840);
      context.fillStyle = "#182147";
      context.font = "bold 34px sans-serif";
      context.fillText("Feuille de route",52,85);
      context.font = "24px sans-serif";
      context.fillText("Page " + n,52,136);
      for (let i=0; i<9; i++) context.fillRect(52,205+i*60,480,1);
      return canvas.toDataURL().split(",")[1];
    }))).map((value, i) => ({name:"page" + i + ".png", mimeType:"image/png", buffer:Buffer.from(value, "base64")}));
    const choose = async (name: string, images: typeof files) => {
      const event = page.waitForEvent("filechooser");
      await dialog.getByRole("button", { name, exact: true }).tap();
      const picker = await event;
      expect(picker.isMultiple()).toBe(name === "Galerie");
      await picker.setFiles(images);
    };
    await choose("Galerie", [{ name: "fake.jpg", mimeType: "image/jpeg", buffer: Buffer.from("text") }]);
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(dialog.getByText(/Enregistrer/)).toHaveCount(0);
    await choose("Galerie", files.slice(0, 2));
    const img = dialog.getByRole("img");
    await expect(img).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
    const first = await img.getAttribute("src");
    await dialog.getByLabel("Page suivante").tap();
    const second = await img.getAttribute("src");
    expect(second).not.toEqual(first);
    await page.screenshot({path:info.outputPath("roadmap-preview.png"), animations:"disabled"});
    await fits(page);
    await dialog.getByText("Enregistrer (2)").tap();
    await saved(2);
    await page.reload();
    await saved(2);
    await page.setViewportSize({ width: 320, height: 640 });
    await button.tap();
    await expect(img).toHaveAttribute("src", first!);
    await dialog.getByLabel("Page suivante").tap();
    await expect(img).toHaveAttribute("src", second!);
    await choose("Photo", [files[2]]);
    await dialog.getByLabel("Retirer cette image").tap();
    await expect(dialog.getByText(/Enregistrer/)).toHaveCount(0);
    await choose("Photo", [files[2]]);
    await fits(page);
    await dialog.getByText("Enregistrer (1)").tap();
    await saved(3);
    await page.getByRole("button", {name:"Feuille de route · Direction du Nord"}).tap();
    await expect(img).toHaveCount(0);
    await dialog.getByLabel("Fermer").tap();
    await open(page, "Artibonite · Nouveau draft");
    await saved(3);
    await page.setViewportSize({width:1024, height:844});
    await expect(page.locator(".dx-roadmap")).toHaveCount(0);
    await page.getByLabel("Actions du dossier").tap();
    await expect(img).toHaveAttribute("src", first!);
    await expect(dialog.locator("input[type=file]")).toHaveCount(0);
    await expect(dialog.getByText("1 / 3")).toBeVisible();
  });
});
