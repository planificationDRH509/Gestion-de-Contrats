import "../../test/importStorage";
import { beforeEach, expect, it } from "vitest";
import { loadImportMapping, saveImportMapping } from "./contractImportDraft";
beforeEach(() => localStorage.clear());
it("reuses a mapping only for the same ordered columns and user/workspace", async () => {
  const headers = ["Identifiant", "Nom complet", "Montant"];
  await saveImportMapping("w", "u", headers, ["nif", "lastName", "salaryNumber"]);
  expect((await loadImportMapping("w", "u", [" IDENTIFIANT ", "Nom   complet", "MONTANT"]))).toEqual(["nif", "lastName", "salaryNumber"]);
  expect((await loadImportMapping("other", "u", headers))).toBeNull();
  expect((await loadImportMapping("w", "other", headers))).toBeNull();
  expect(await loadImportMapping("w", "u", [...headers].reverse())).toBeNull();
});
it("ignores corrupt stored mappings", async () => {
  const key = "contract_import_mapping:w:u:[\"nif\"]";
  localStorage.setItem(key, '["nonexistent-field"]');
  expect((await loadImportMapping("w", "u", ["NIF"]))).toBeNull();
});

it("ignores malformed optional column preferences while preserving the source", async () => {
  const key = 'contract_import_mapping:w:u:["nif"]';
  localStorage.setItem(key, "{broken");
  expect(await loadImportMapping("w", "u", ["NIF"])).toBeNull();
  expect(localStorage.getItem(key)).toBe("{broken");
});
