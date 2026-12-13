import type { ContractAuditHistory } from "../data/types";
import { createId } from "./uuid";

export type CommentEntry = {
  id: string;
  text: string;
  authorId: string | null;
  authorName: string;
  kind: "user" | "system" | "legacy";
  createdAt: string | null;
};

type Author = { id: string; name?: string; username?: string };

export function userComment(text: string, author: Author): CommentEntry {
  return {
    id: createId(), text: text.trim(), kind: "user", authorId: author.id,
    authorName: author.name?.trim() || author.username?.trim() || "Utilisateur inconnu",
    createdAt: new Date().toISOString()
  };
}

export function systemComment(text: string): CommentEntry {
  return { id: createId(), text: text.trim(), kind: "system", authorId: null, authorName: "Système", createdAt: new Date().toISOString() };
}

// The same JSON array travels through SQLite, Supabase TEXT columns and the offline queue.
export function writeComments(entries: CommentEntry[]) {
  const comments = entries.filter(entry => entry.text.trim());
  return comments.length ? JSON.stringify(comments) : null;
}

export function parseCommentArray(raw: string): CommentEntry[] | null {
  if (!raw.trimStart().startsWith("[")) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (Array.isArray(value) && value.every(entry =>
      entry && typeof entry.id === "string" && entry.id && typeof entry.text === "string" &&
      typeof entry.authorName === "string" && entry.authorName.trim() &&
      (entry.kind === "user" ? typeof entry.authorId === "string" && entry.authorId :
        (entry.kind === "legacy" || entry.kind === "system") && entry.authorId === null) &&
      (entry.createdAt === null || typeof entry.createdAt === "string" && Number.isFinite(Date.parse(entry.createdAt)))
    ) && new Set(value.map(entry => entry.id)).size === value.length) return value;
  } catch { /* An old free-text note can start with a bracket. */ }
  return null;
}

const previousImport = "Ancien contrat remplacé à l’import\nContrat : ";

function legacyTexts(raw: string) {
  return raw.replace(/\r\n/g, "\n").split(/^[ \t]*\*\*\*[ \t]*$|\n\n(?=Ancien contrat remplacé à l’import\nContrat : )/m)
    .map(part => part.trim()).filter(Boolean);
}

export function readComments(raw?: string | null, history?: ContractAuditHistory): CommentEntry[] {
  if (!raw?.trim()) return [];
  const parsed = parseCommentArray(raw);
  if (parsed) return parsed;
  const entries = legacyTexts(raw).map((text, index): CommentEntry => {
    const system = text.startsWith(previousImport);
    return { id: "legacy-" + index, text, kind: system ? "system" : "legacy",
      authorId: null, authorName: system ? "Système" : "Auteur inconnu", createdAt: null };
  });
  // Walk only a continuous trail of proven additions. A contract's owner may
  // have nothing to do with the comments already present at creation.
  if (history?.entries) {
    let current = raw;
    for (let i = history.entries.length - 1; i >= 0 && current; i--) {
      const event = history.entries[i];
      const change = event.changes?.find(item => item.field === "commentaire");
      if (!change) continue;
      if (change.newValue !== current) break;
      const before = typeof change.previousValue === "string" ? change.previousValue : "";
      const parts = legacyTexts(current);
      const previous = legacyTexts(before);
      if (parts.length !== previous.length + 1 || previous.some((text, index) => parts[index] !== text)) break;
      const entry = entries[previous.length];
      const name = event.actor?.name?.trim();
      if (entry.kind === "legacy" && name) {
        entry.authorId = event.actor.id || null;
        entry.authorName = name;
        if (entry.authorId) entry.kind = "user";
        else if (name === "Système" || name === "Système / modification externe") entry.kind = "system";
        if (Number.isFinite(Date.parse(event.at))) entry.createdAt = event.at;
      }
      current = before;
    }
  }
  return entries;
}

export function commentText(raw?: string | null) {
  return readComments(raw).map(entry => entry.kind === "legacy" ? entry.text : entry.authorName + " · " + entry.text).join("\n");
}

// Three-way merge by entry ID. Independent additions must survive even when
// their device clock is older. Only competing edits of the same entry use it.
export function mergeComments(base: string | null, local: string | null, remote: string | null, localWins: boolean) {
  const byId = (value: string | null) => new Map(readComments(value).map(entry => [entry.id, entry]));
  const before = byId(base);
  const next = byId(local);
  const merged = byId(remote);
  for (const id of new Set([...before.keys(), ...next.keys()])) {
    const original = before.get(id);
    const edited = next.get(id);
    const current = merged.get(id);
    if (original?.text === edited?.text) continue;
    if (current?.text !== original?.text && !localWins) continue;
    if (edited) merged.set(id, edited);
    else merged.delete(id);
  }
  return writeComments([...merged.values()]);
}
