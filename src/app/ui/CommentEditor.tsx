import { useMemo, type Ref } from "react";
import { Pencil, Trash2 } from "lucide-react";
import type { ContractAuditHistory } from "../../data/types";
import { useAuth } from "../../features/auth/auth";
import { readComments, userComment, writeComments, type CommentEntry } from "../../lib/comments";
import { useClearSessionGroup, useSessionState } from "../../lib/navigationState";
import "./comments.css";

type Draft = { text: string; edits: Record<string, string | null> };
const emptyDraft: Draft = { text: "", edits: {} };

export function useCommentEditor(raw?: string | null, history?: ContractAuditHistory, sessionKey = "") {
  const { user } = useAuth();
  const entries = useMemo(() => readComments(raw, history), [raw, history]);
  const [draft, setDraft] = useSessionState(sessionKey, emptyDraft);
  const clear = useClearSessionGroup(sessionKey);
  const canEdit = (entry: CommentEntry) => entry.kind === "legacy" || entry.authorId === user?.id;
  const changed = Boolean(draft.text.trim()) || entries.some(entry => {
    const edit = draft.edits[entry.id];
    return canEdit(entry) && edit !== undefined && edit?.trim() !== entry.text;
  });

  function serialize() {
    if (!changed || !user) return raw ?? null;
    const updated = entries.flatMap(entry => {
      const edit = draft.edits[entry.id];
      if (!canEdit(entry) || edit === undefined || edit?.trim() === entry.text) return [entry];
      if (!edit?.trim()) return [];
      return [entry.kind === "legacy" ? { ...userComment(edit, user), id: entry.id } : { ...entry, text: edit.trim() }];
    });
    if (draft.text.trim()) updated.push(userComment(draft.text, user));
    return writeComments(updated);
  }

  return {
    entries, changed, serialize, canEdit, draft,
    reset: () => { if (sessionKey) clear(); },
    setText: (text: string) => setDraft(current => ({ ...current, text })),
    edit: (id: string, text: string | null) =>
      setDraft(current => ({ ...current, edits: { ...current.edits, [id]: text } }))
  };
}

const dateFormat = new Intl.DateTimeFormat("fr-HT", { dateStyle: "medium", timeStyle: "short" });
type Editor = ReturnType<typeof useCommentEditor>;

export function CommentList({ entries, editor }: { entries: CommentEntry[]; editor?: Editor }) {
  if (!entries.length) return null;
  return <div className="comment-thread">
    {entries.map(entry => {
      const edit = editor?.draft.edits[entry.id];
      if (edit === null) return null;
      return <article key={entry.id} className="comment-entry">
        <header>
          <strong>{entry.authorName}</strong>
          {entry.createdAt && <time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))}</time>}
          {editor?.canEdit(entry) && <div>
            {edit === undefined && <button type="button" aria-label="Modifier le commentaire" title="Modifier le commentaire"
              onClick={() => editor.edit(entry.id, entry.text)}><Pencil size={15} /></button>}
            <button type="button" aria-label="Supprimer le commentaire" title="Supprimer le commentaire"
              onClick={() => editor.edit(entry.id, null)}><Trash2 size={15} /></button>
          </div>}
        </header>
        {editor && edit !== undefined ?
          <textarea autoFocus className="textarea" rows={3} aria-label="Modifier le commentaire"
            value={edit} onChange={event => editor.edit(entry.id, event.target.value)} />
          : <p>{entry.text}</p>}
      </article>;
    })}
  </div>;
}

export function CommentEditor({ editor, inputRef }: { editor: Editor; inputRef?: Ref<HTMLTextAreaElement> }) {
  return <>
    <CommentList entries={editor.entries} editor={editor} />
    <textarea ref={inputRef} className="textarea comment-input" rows={3} aria-label="Commentaire"
      placeholder="Ajouter un commentaire..." value={editor.draft.text} onChange={event => editor.setText(event.target.value)} />
  </>;
}
