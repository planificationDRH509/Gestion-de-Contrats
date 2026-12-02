import { useState } from "react";
import { useDrafts } from "./draftsApi";

export function DraftsSettings() {
  const { registry, save, saving, error, readOnly } = useDrafts();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const currentId = selectedId ?? registry?.currentDraftId ?? "";

  async function select() {
    if (!registry) return;
    try {
      await save({ action: "select", draftId: currentId, expectedDraftId: registry.currentDraftId });
      setSelectedId(null);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Enregistrement impossible.");
    }
  }

  return (
    <section className="card settings-form-card">
      <div className="card-heading">
        <div className="card-heading-icon"><span className="material-symbols-rounded" aria-hidden="true">description</span></div>
        <h2>Draft actuel</h2>
      </div>
      {(message || error) && <p className="form-error" role="alert">{message || error?.message}</p>}
      <div className="form-group">
        <label className="label" htmlFor="current-contract-draft">Draft actuel</label>
        <select id="current-contract-draft" className="select" value={currentId} disabled={readOnly || saving || !registry} onChange={event => setSelectedId(event.target.value)}>
          {!registry && <option value="">—</option>}
          {registry?.drafts.map(draft => <option key={draft.id} value={draft.id}>{draft.name}</option>)}
        </select>
      </div>
      <div className="form-actions settings-form-actions">
        <button className="button button-primary" disabled={readOnly || saving || !registry || currentId === registry.currentDraftId} onClick={() => void select()}>Définir comme draft actuel</button>
      </div>
    </section>
  );
}
