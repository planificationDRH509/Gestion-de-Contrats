import { describe, expect, it } from "vitest";
import { appendContractAuditEntry, createContractAuditHistory } from "./contractAudit";
import { commentText, readComments, systemComment, userComment, writeComments } from "./comments";

const author = { id: "u", name: "Marie Pierre", username: "marie", taskSessionToken: "private-token" };

describe("comment threads", () => {
  it("stores separate signed messages, preserving stars, line breaks and literal JSON only as text", () => {
    const entries = [userComment('  Note\n***\n{"text":"école"}  ', author), systemComment("Bilan")];
    const raw = writeComments(entries)!;
    expect(JSON.parse(raw)).toEqual(entries);
    expect(raw).not.toContain("private-token");
    expect(readComments(raw)).toEqual(entries);
    expect(entries[0]).toMatchObject({ kind: "user", authorId: "u", authorName: "Marie Pierre", text: 'Note\n***\n{"text":"école"}' });
    expect(entries[1]).toMatchObject({ authorName: "Système", kind: "system", authorId: null });
    expect(commentText(raw)).not.toContain("authorId");
    expect(writeComments([userComment("  ", author)])).toBeNull();
  });

  it("keeps unrecognized notes and only credits a proven addition from the audit trail", () => {
    const original = "Note *** originale";
    const raw = original + "\r\n***\r\nÀ vérifier";
    const history = appendContractAuditEntry(createContractAuditHistory(author), {
      actor: author, action: "comment", changes: [{ field: "commentaire", previousValue: original, newValue: raw }]
    });
    expect(readComments(raw, history)).toMatchObject([
      { text: original, authorId: null, kind: "legacy" },
      { text: "À vérifier", authorId: author.id, authorName: author.name, kind: "user" }
    ]);
    expect(readComments("Sans preuve", history)[0].authorId).toBeNull();
    for (const text of ["[illisible", '[{"other":"texte"}]']) expect(readComments(text)[0].text).toBe(text);
    expect(readComments("Fichier\n\nAncien contrat remplacé à l’import\nContrat : 123")).toMatchObject([
      { text: "Fichier", kind: "legacy" }, { kind: "system", authorName: "Système" }
    ]);
  });
});
