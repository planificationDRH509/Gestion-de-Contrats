import { expect, test, type Page } from "@playwright/test";
import { LEGACY_MINISTER } from "../../src/lib/ministers";
import { LEGACY_DRAFT } from "../../src/lib/drafts";

const url = "http://127.0.0.1:5179/app/contrats";

async function openRowAlerts(page: Page) {
  await page.locator(".contracts-sheet-row-shell").filter({ has: page.locator(".contracts-sheet-row-new") })
    .first().getByRole("button", { name: "Actions de la ligne" }).click();
  await page.getByRole("menuitem", { name: /^Alertes/ }).click();
}

test.beforeEach(async ({ page }) => {
  await page.route("**/*.supabase.co/**", route => route.abort());
  await page.addInitScript(({ minister, draft }) => {
    Object.defineProperty(navigator, "onLine", { get: () => false });
    localStorage.setItem("contribution_auth", JSON.stringify({ id: "alert-user", username: "admin", role: "admin",
      workspaceId: "workspace_default", taskSessionToken: "fixture", name: "Test" }));
    localStorage.setItem("contribution_last_activity", String(Date.now()));
    localStorage.setItem("contribution_ministers_v1:supabase", JSON.stringify({ ministers: [minister], currentMinisterId: minister.id }));
    localStorage.setItem("contribution_drafts_v1:supabase", JSON.stringify({ drafts: [draft], currentDraftId: draft.id }));
  }, { minister: LEGACY_MINISTER, draft: LEGACY_DRAFT });
});

test("conserve les alertes du tableur, puis permet de les lever depuis la carte", async ({ page }) => {
  await page.goto(url + "/nouveau");
  const dialog = page.getByRole("dialog");
  await openRowAlerts(page);
  await dialog.getByLabel("CV", { exact: true }).selectOption("missing");
  for (const name of ["Termes de référence", "Permis de conduite", "Diplôme", "Licence"]) {
    await dialog.getByRole("combobox", { name, exact: true }).selectOption("missing");
  }
  const fiscal = dialog.getByRole("group", { name: "Signalements du numéro · Matricule fiscal" });
  const national = dialog.getByRole("group", { name: "Signalements du numéro · Carte d’identification nationale" });
  await fiscal.getByLabel("NIF invalide", { exact: true }).check();
  await fiscal.getByLabel("Le NIF ne correspond pas au nom").check();
  await national.getByLabel("NINU invalide", { exact: true }).check();
  await national.getByLabel("Le NINU ne correspond pas au nom").check();
  await dialog.getByRole("combobox", {name: "Matricule fiscal", exact: true}).selectOption("illegible");
  await expect(dialog.getByRole("button", { name: "Ajouter une pièce" })).toHaveCount(0);
  await page.emulateMedia({ media: "print" });
  await expect(dialog).toBeHidden();
  await expect(page.locator("body")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await dialog.getByLabel("Déclaration définitive d’impôt", { exact: true }).selectOption("illegible");
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await page.reload();
  await openRowAlerts(page);
  await expect(dialog.getByLabel("Déclaration définitive d’impôt", { exact: true })).toHaveValue("illegible");
  await expect(national.getByLabel("NINU invalide", { exact: true })).toBeChecked();
  await dialog.getByRole("button", { name: "Annuler" }).click();
  await page.locator('.contracts-sheet-row-new [data-sheet-col="0"]').first().evaluate(el => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", ["1234567890", "Marie", "Jean", "F", "", "Delmas", "Comptable", "Direction", "35000", "6"].join("\t"));
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
  });
  await page.getByRole("button", { name: /Enregistrer les lignes collées/ }).click();
  await expect(page.locator("#sheet-recent-contracts").getByRole("button", { name: "Actions de la ligne" })).toBeVisible();
  await page.locator("#sheet-recent-contracts").getByRole("button", { name: "Actions de la ligne" }).click();
  await page.getByRole("menuitem", { name: "Alertes (11)" }).click();
  await expect(dialog.getByLabel("CV", { exact: true })).toHaveValue("missing");
  await dialog.getByRole("button", { name: "Annuler" }).click();

  await page.goto(url);
  const card = page.locator(".contracts-row").filter({ hasText: "Marie" });
  await expect(card.getByText("11 alertes")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await card.locator(".mobile-contract-toggle").click();
  await expect(card).toContainText("NIF invalide");
  await expect(card.getByRole("button", { name: "Actions autorisées" })).toHaveCount(0);
  await page.setViewportSize({ width: 1024, height: 844 });
  await card.getByRole("button", { name: "Actions autorisées" }).click();
  await page.getByRole("menuitem", { name: "Alertes (11)" }).click();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  for (const name of ["Diplôme", "Licence"]) {
    await expect(dialog.getByRole("combobox", { name, exact: true })).toHaveValue("missing");
  }
  for (const label of ["NIF invalide", "Le NIF ne correspond pas au nom", "NINU invalide", "Le NINU ne correspond pas au nom"]) {
    const issue = dialog.getByRole("checkbox", { name: label, exact: true });
    await expect(issue).toBeChecked();
    await issue.uncheck();
  }
  for (const document of ["CV", "Matricule fiscal", "Diplôme", "Licence", "Termes de référence", "Permis de conduite", "Déclaration définitive d’impôt"]) {
    await dialog.getByLabel(document, { exact: true }).selectOption("");
  }
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await card.getByRole("button", { name: "Actions autorisées" }).click();
  await page.getByRole("menuitem", { name: "Alertes", exact: true }).click();
  await expect(dialog.getByLabel("CV", { exact: true })).toHaveValue("");
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
});

test("reprend les alertes Diplôme et Licence déjà saisies comme pièces personnalisées", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("new_contract_entry_mode", "form");
    localStorage.setItem("contract_unsaved_draft:form:workspace_default:alert-user:new:default", JSON.stringify({
      value: { documentAlerts: [{ document: "Diplôme", status: "missing" }, { document: "Licence", status: "illegible" }] }
    }));
  });
  await page.goto(url + "/nouveau");
  await page.getByRole("button", { name: "Actions du nouveau contrat" }).click();
  await page.getByRole("menuitem", { name: "Alertes (2)" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "Diplôme", exact: true })).toHaveValue("missing");
  await expect(dialog.getByRole("combobox", { name: "Licence", exact: true })).toHaveValue("illegible");
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
});

test("le formulaire conserve une alerte à la création et réinitialise le contrat suivant", async ({ page }) => {
  await page.goto(url + "/nouveau");
  await page.getByRole("group", { name: "Mode de saisie" }).getByRole("button", { name: /Formulaire/ }).click();
  await page.getByRole("button", { name: "Actions du nouveau contrat" }).click();
  await page.getByRole("menuitem", { name: "Alertes", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: "NINU invalide", exact: true }).check();
  await dialog.getByRole("combobox", { name: "Carte d’identification nationale", exact: true }).selectOption("missing");
  await dialog.getByLabel("Déclaration définitive d’impôt").selectOption("illegible");
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Actions du nouveau contrat" }).click();
  await page.getByRole("menuitem", { name: "Alertes (3)" }).click();
  await expect(dialog.getByRole("checkbox", { name: "NINU invalide", exact: true })).toBeChecked();
  await expect(dialog.getByRole("combobox", { name: "Carte d’identification nationale", exact: true })).toHaveValue("missing");
  await expect(dialog.getByLabel("Déclaration définitive d’impôt")).toHaveValue("illegible");
  await dialog.getByRole("button", { name: "Annuler" }).click();
  await page.locator('[name="nif"]').fill("2223334445");
  await page.locator('[name="firstName"]').fill("Anne");
  await page.locator('[name="lastName"]').fill("Paul");
  await page.getByRole("radio", { name: /Femme/ }).click();
  const fields = page.locator(".contract-quick-form");
  await fields.locator('[name="address"]').fill("Delmas");
  await fields.locator('[name="position"]').fill("Analyste");
  await fields.locator('[name="assignment"]').fill("Direction");
  await fields.locator('[name="salaryNumber"]').fill("35000");
  await fields.locator('[type="submit"]').click();
  await expect(page.getByText(/Prêt pour une nouvelle saisie|Contrat enregistré sur cet appareil/)).toBeVisible();
  await page.getByRole("button", { name: "Actions du nouveau contrat" }).click();
  await expect(page.getByRole("menuitem", { name: "Alertes", exact: true })).toBeVisible();
  await page.goto(url);
  await expect(page.locator(".contracts-row").filter({ hasText: "Anne" }).getByText("3 alertes")).toBeVisible();
});
