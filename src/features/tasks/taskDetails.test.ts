import { describe, expect, it } from "vitest";
import { readTaskDetails, writeTaskDetails } from "./taskDetails";

describe("private task details", () => {
  it("retains the body and checkmarks when an edit removes the date and a contract tag", () => {
    const ref = { nif: "123-456-789-0", id: "selected-contract" };
    const items = [{ key: 1, label: "Signer", checked: true }];
    const notes = writeTaskDetails("Relire (#1234567890).", "Texte existant", items, "2028-02-29", [ref]);
    const details = readTaskDetails(notes);
    expect(details).toMatchObject({ body: "Texte existant", dueDate: "2028-02-29", contracts: [ref],
      items: [{ label: "Signer", checked: true }] });
    expect(writeTaskDetails("Classer", details.body, details.items, "", details.contracts))
      .toBe("Texte existant\n\n- [x] Signer");
  });

  it.each(["Texte historique", "@mes-taches/1 texte", '@mes-taches/1 {"dueDate":"2026-13-12","contracts":[]}'])(
    "preserves unrecognized text as a legacy task body", body => {
      expect(readTaskDetails(body)).toEqual({ items: [], body, dueDate: "", contracts: [] });
    }
  );
});
