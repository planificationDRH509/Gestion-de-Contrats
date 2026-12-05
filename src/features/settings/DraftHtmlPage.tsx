import { extractDraftStyles } from "./draftStyles";
import { ContractTemplateBody } from "../contracts/ContractTemplateBody";
import { useDrafts } from "./draftsApi";
import { createId } from "../../lib/uuid";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  DraftTemplateType,
  draftTemplateOptions,
  buildTemplateVariables,
  getDefaultTemplate,
  loadTemplateByType,
  saveTemplateByType,
  templateVariables,
  renderTemplate
} from "./contractTemplate";
import { Contract } from "../../data/types";
import "./DraftHtmlPage.css";
import { useInstitutionPrepositions } from '../institutions/institutionPrepositionsApi';
import { useMinisters } from './ministersApi';

const sampleContract: Contract = {
  id: "sample-0001",
  workspaceId: "workspace_default",
  applicantId: null,
  status: "draft",
  gender: "Femme",
  firstName: "Nadine",
  lastName: "Pierre",
  nif: "000-000-000-0",
  ninu: "0000000000",
  address: "12, Rue des Palmes, Port-au-Prince",
  position: "Assistante administrative",
  assignment: "Direction générale",
  salaryNumber: 45000,
  salaryText: "quarante-cinq mille",
  durationMonths: 12,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString()
};

export function DraftHtmlPage() {
  const { registry: drafts, save: saveDraft, saving, error: draftsError, readOnly } = useDrafts();
  const [draftId, setDraftId] = useState("");
  const [draftName, setDraftName] = useState("");
  const initialized = useRef(false);
  const { registry } = useMinisters();
  const minister = registry?.ministers.find(m => m.id === registry.currentMinisterId);
  const { rules: prepositions } = useInstitutionPrepositions();
  const [selectedDraft, setSelectedDraft] = useState<DraftTemplateType>("contract");
  const readOnlyContract = selectedDraft === "contract" && readOnly;
  const [template, setTemplate] = useState(() => loadTemplateByType("contract"));
  const [activeTab, setActiveTab] = useState<"editor" | "css" | "preview">("editor");
  const [message, setMessage] = useState<string | null>(null);
  
  const htmlRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (selectedDraft === "contract" && drafts) {
      const current = drafts.drafts.find(d => d.id === drafts.currentDraftId)!;
      setDraftId(current.id); setDraftName(current.name); setTemplate(current);
    } else setTemplate(loadTemplateByType(selectedDraft));
    setMessage(null);
  }, [selectedDraft]);

  useEffect(() => {
    if (drafts && !initialized.current && selectedDraft === "contract") {
      const current = drafts.drafts.find(d => d.id === drafts.currentDraftId)!;
      setDraftId(current.id); setDraftName(current.name); setTemplate(current);
      initialized.current = true;
    }
  }, [drafts, selectedDraft]);
  const pendingId = useMemo(() => createId(), [draftName, template.html, template.css]);
  const savedDraft = drafts?.drafts.find(d => d.id === draftId);
  const unchanged = savedDraft?.name === draftName.trim() && savedDraft.html === template.html && savedDraft.css === template.css;

  const previewTemplate = useMemo(() => extractDraftStyles(template), [template]);
  const previewHtml = useMemo(() => {
    return renderTemplate(
      previewTemplate.html,
      buildTemplateVariables(sampleContract, undefined, undefined, prepositions, minister)
    );
  }, [previewTemplate.html, prepositions, minister]);

  const handleSave = async () => {
    try {
      if (selectedDraft === "contract") {
        const id = unchanged ? draftId : pendingId;
        await saveDraft({ action: "add", draft: { id, name: draftName, html: template.html, css: template.css } });
        setDraftId(id);
      } else saveTemplateByType(selectedDraft, template);
      setMessage("Enregistré avec succès !");
      setTimeout(() => setMessage(null), 3000);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Erreur lors de l’enregistrement");
    }
  };

  const handleReset = () => {
    if (window.confirm("Réinitialiser ce modèle aux valeurs par défaut ?")) {
      const defaultTpl = getDefaultTemplate(selectedDraft);
      setTemplate(defaultTpl);
    }
  };

  function insertVariable(variableKey: string) {
    if (activeTab !== "editor") setActiveTab("editor");
    setTimeout(() => {
      const target = htmlRef.current;
      if (!target) return;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const text = target.value;
      const newValue = text.substring(0, start) + variableKey + text.substring(end);
      setTemplate({ ...template, html: newValue });
      setTimeout(() => {
        target.focus();
        target.setSelectionRange(start + variableKey.length, start + variableKey.length);
      }, 0);
    }, 100);
  }

  return (
    <div className="page-container">
      <div className="section-header">
        <div>
          <span className="page-eyebrow">Paramètres</span>
          <h1 className="section-title">Modèles de Documents</h1>
          <div className="section-subtitle">Éditez le code HTML/CSS de vos contrats.</div>
        </div>
        <div className="toolbar">
          <button className="btn btn-outline" onClick={handleReset} disabled={readOnlyContract}>
            <span className="material-symbols-rounded">restart_alt</span>
            Défaut
          </button>
          <button className="btn btn-primary" onClick={handleSave} disabled={readOnlyContract || saving || selectedDraft === "contract" && !drafts}>
            <span className="material-symbols-rounded">save</span>
            Enregistrer
          </button>
        </div>
      </div>

      <div className="model-selector-bar">
        {draftTemplateOptions.map((opt) => (
          <button
            key={opt.type}
            className={`model-selector-btn ${selectedDraft === opt.type ? "active" : ""}`}
            onClick={() => setSelectedDraft(opt.type)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {selectedDraft === "contract" && (
        <div className="toolbar">
          <select className="select" aria-label="Draft" value={draftId} disabled={saving || !drafts} onChange={event => {
            const draft = drafts?.drafts.find(d => d.id === event.target.value);
            if (draft) { setDraftId(draft.id); setDraftName(draft.name); setTemplate(draft); setMessage(null); }
          }}>
            {!draftId && <option value="">Nouveau draft</option>}
            {drafts?.drafts.map(draft => <option key={draft.id} value={draft.id}>{draft.name}{draft.id === drafts.currentDraftId ? " — actuel" : ""}</option>)}
          </select>
          <input className="input" aria-label="Nom du draft" placeholder="Nom du draft" value={draftName} readOnly={readOnlyContract} maxLength={200} onChange={event => setDraftName(event.target.value)} />
          <button className="btn btn-outline" disabled={readOnlyContract || saving || !drafts} onClick={() => {
            setDraftId(""); setDraftName(""); setMessage(null);
          }}>Nouveau draft</button>
          <button className="btn btn-outline" disabled={readOnlyContract || saving || !unchanged || draftId === drafts?.currentDraftId} onClick={async () => {
            if (!drafts) return;
            try { await saveDraft({ action: "select", draftId, expectedDraftId: drafts.currentDraftId }); setMessage(null); }
            catch (error) { setMessage(error instanceof Error ? error.message : "Enregistrement impossible."); }
          }}>Définir comme actuel</button>
        </div>
      )}
      {draftsError && selectedDraft === "contract" && <p role="alert">{draftsError.message}</p>}

      <div className="editor-layout-grid">
        <aside className="toolbox-sidebar">
          <h3 className="toolbox-title">Variables</h3>
          <p className="toolbox-help">Cliquez pour insérer</p>
          <div className="variables-grid">
            {templateVariables.map((v) => (
              <button key={v.key} className="variable-item" onClick={() => insertVariable(v.key)} disabled={readOnlyContract}>
                <span className="v-key">{v.key}</span>
                <span className="v-label">{v.label}</span>
              </button>
            ))}
          </div>
        </aside>

        <main className="editor-workspace">
          <div className="workspace-tabs">
            <button className={`w-tab ${activeTab === "editor" ? "active" : ""}`} onClick={() => setActiveTab("editor")}>
              <span className="material-symbols-rounded">code</span>
              Éditeur de Code
            </button>
            <button className={`w-tab ${activeTab === "css" ? "active" : ""}`} onClick={() => setActiveTab("css")}>CSS</button>
            <button className={`w-tab ${activeTab === "preview" ? "active" : ""}`} onClick={() => setActiveTab("preview")}>
              <span className="material-symbols-rounded">visibility</span>
              Aperçu en Direct
            </button>
            {message && <div className="save-indicator">{message}</div>}
          </div>

          <div className="workspace-view">
            {activeTab === "editor" ? (
              <textarea
                ref={htmlRef}
                className="code-editor"
                value={template.html}
                readOnly={readOnlyContract}
                onChange={(e) => setTemplate({ ...template, html: e.target.value })}
                spellCheck={false}
                placeholder="Introduisez votre code HTML et <style> ici..."
              />
            ) : activeTab === "css" ? (
              <textarea className="code-editor" aria-label="CSS du draft" value={template.css} readOnly={readOnlyContract} onChange={event => setTemplate({ ...template, css: event.target.value })} spellCheck={false} />
            ) : (
              <div className="live-preview-container">
                <div className="paper-preview">
                  <style>{`@scope (.paper-preview) { ${previewTemplate.css} }`}</style>
                  <ContractTemplateBody html={previewHtml} />
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
