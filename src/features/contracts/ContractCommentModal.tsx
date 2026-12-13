import { useEffect, useRef, useState } from "react";
import { CommentEditor, useCommentEditor } from "../../app/ui/CommentEditor";
import type { ContractAuditHistory } from "../../data/types";

type ContractCommentModalProps = {
  contractLabel: string;
  value?: string | null;
  history?: ContractAuditHistory;
  sessionKey?: string;
  isSaving?: boolean;
  onClose: () => void;
  onSave: (value: string | null) => Promise<unknown> | void;
};

export function ContractCommentModal({
  contractLabel, value, history, sessionKey, isSaving = false, onClose, onSave
}: ContractCommentModalProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editor = useCommentEditor(value, history, sessionKey);
  const [error, setError] = useState("");
  useEffect(() => {
    const frame = requestAnimationFrame(() => textareaRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  function close() {
    editor.reset();
    onClose();
  }

  async function save() {
    if (!editor.changed || isSaving) return;
    setError("");
    try {
      await onSave(editor.serialize());
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer le commentaire.");
    }
  }

  return (
    <div className="contract-comment-modal" onMouseDown={() => { if (!isSaving) close(); }}
      role="dialog" aria-modal="true" aria-label={`Commentaire du contrat ${contractLabel}`}
      onKeyDown={event => {
        if (event.key === "Escape" || ((event.ctrlKey || event.metaKey) && event.key === "Enter")) {
          event.preventDefault();
          event.stopPropagation();
          if (isSaving) return;
          if (event.key === "Escape") close();
          else void save();
        }
      }}>
      <div className="contract-comment-modal-card" onMouseDown={event => event.stopPropagation()}>
        <div className="contract-comment-modal-title">Commentaire · {contractLabel}</div>
        <fieldset disabled={isSaving}>
          <CommentEditor editor={editor} inputRef={textareaRef} />
        </fieldset>
        {error && <p role="alert" className="task-editor-error">{error}</p>}
        <div className="contract-comment-modal-actions">
          <button type="button" className="btn btn-outline" onClick={close} disabled={isSaving}>Annuler</button>
          <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={isSaving || !editor.changed}>
            Enregistrer
          </button>
        </div>
      </div>
    </div>
  );
}
