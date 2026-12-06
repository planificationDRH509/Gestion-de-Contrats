import { useMemo, useRef, useState } from "react";
import { CONTRACT_DRAFTS_2026 } from "../../lib/contractDrafts2026";
import type { ContractDraft, ContractTemplate } from "../../lib/drafts";
import { createId } from "../../lib/uuid";
import { getDefaultTemplate, templateVariables, type DraftTemplateType } from "./contractTemplate";
import { DraftPreview } from "./DraftPreview";

type Props = {
  template: ContractTemplate;
  name: string;
  contractId?: string;
  localType?: DraftTemplateType;
  isNew: boolean;
  writable: boolean;
  saving: boolean;
  current: boolean;
  onSelectDefault?: () => Promise<unknown>;
  onSave: (draft: ContractDraft) => Promise<void>;
};

export function DraftEditor({ template, name, contractId, localType, isNew, writable, saving, current, onSelectDefault, onSave }: Props) {
  const [tab, setTab] = useState<"Aperçu" | "HTML" | "CSS">(isNew ? "HTML" : "Aperçu");
  const [changes, setChanges] = useState<ContractTemplate | null>(null);
  const [savedLocal, setSavedLocal] = useState<ContractTemplate | null>(null);
  const [draftName, setDraftName] = useState(name);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  const saved = savedLocal ?? template;
  const content = changes ?? saved;
  const dirty = content.html !== saved.html || content.css !== saved.css || draftName.trim() !== name;
  const locked = !writable || saving;
  const pendingId = useMemo(() => createId(), [draftName, content.html, content.css]);
  const defaultTemplate = localType ? getDefaultTemplate(localType)
    : CONTRACT_DRAFTS_2026.find(draft => draft.id === contractId) ?? template;

  function update(next: ContractTemplate) {
    setChanges(next);
    setMessage("");
    setFailure("");
  }

  async function submit() {
    setMessage("");
    setFailure("");
    try {
      await onSave({ html: content.html, css: content.css, name: draftName.trim(), id: pendingId });
      if (localType) setSavedLocal(content);
      setMessage("Draft enregistré.");
    } catch (error) {
      setFailure((error as { message?: string })?.message || "Enregistrement impossible.");
    }
  }

  async function selectDefault() {
    setFailure("");
    try { await onSelectDefault?.(); }
    catch (error) { setFailure((error as { message?: string })?.message || "Sélection impossible."); }
  }

  function insertVariable(key: string) {
    const target = editor.current;
    if (!target) return;
    const { selectionStart: start, selectionEnd: end } = target;
    update({ ...content, html: content.html.slice(0, start) + key + content.html.slice(end) });
    requestAnimationFrame(() => {
      target.focus();
      target.setSelectionRange(start + key.length, start + key.length);
    });
  }

  return (
    <section className="draft-workspace" aria-label="Éditeur du draft">
      <div className="draft-controls">
        <div className="draft-tabs" role="group" aria-label="Affichage du draft">
          {(["Aperçu", "HTML", "CSS"] as const).map(item =>
            <button type="button" key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>
          )}
        </div>
        {current && <span className="draft-default">Par défaut sans exercice fiscal</span>}
        {!current && onSelectDefault && !dirty && <button className="button button-secondary" disabled={saving} onClick={selectDefault}>Définir par défaut sans exercice fiscal</button>}
        {!writable && <span className="draft-default">Lecture seule</span>}
      </div>

      {tab === "Aperçu" ? <DraftPreview template={content} contractId={contractId} /> : (
        <div className="draft-edit-fields">
          {!localType && writable && <label className="label">Nom du draft
            <input className="input" value={draftName} maxLength={200} disabled={saving} onChange={event => {
              setDraftName(event.target.value);
              setMessage("");
              setFailure("");
            }} />
          </label>}
          <textarea
            ref={editor}
            className="draft-code"
            aria-label={tab === "HTML" ? "HTML du draft" : "CSS du draft"}
            value={tab === "HTML" ? content.html : content.css}
            readOnly={locked}
            spellCheck={false}
            onChange={event => update({ ...content, [tab === "HTML" ? "html" : "css"]: event.target.value })}
          />
          {tab === "HTML" && writable && <details className="draft-variables">
            <summary>Variables</summary>
            <div>
              {templateVariables.map(variable => <button className="button button-secondary" key={variable.key} disabled={saving}
                title={variable.label} onClick={() => insertVariable(variable.key)}>{variable.key}</button>)}
            </div>
          </details>}
        </div>
      )}

      {writable && (tab !== "Aperçu" || dirty) && <div className="draft-actions draft-footer">
        <button className="button button-primary" disabled={saving || !dirty || !content.html.trim() || !localType && !draftName.trim()} onClick={submit}>
          {isNew || localType ? "Enregistrer" : "Enregistrer une version"}
        </button>
        <button className="button button-secondary" disabled={saving || (content.html === defaultTemplate.html && content.css === defaultTemplate.css && draftName === name)} onClick={() => {
          if (window.confirm("Rétablir le contenu de ce draft ?")) {
            update(defaultTemplate);
            setDraftName(name);
          }
        }}>Rétablir</button>
      </div>}
      {message && <p className="draft-feedback" role="status">{message}</p>}
      {failure && <p className="draft-feedback form-error" role="alert">{failure}</p>}
    </section>
  );
}
