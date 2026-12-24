import { useEffect, useState, type FormEvent } from "react";
import type { Applicant, Contract } from "../../data/types";
import { getContractApplicant, useUpdateIdentification } from "../identification/identificationApi";
import { ListDialog } from "../lists/ListDialog";
import "../lists/lists.css";

export function ContractPhoneDialog({ contract, onClose }: { contract: Contract; onClose: () => void }) {
  const [person, setPerson] = useState<Applicant>();
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const update = useUpdateIdentification();
  const id = contract.applicantId || contract.nif;
  const { workspaceId } = contract;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const applicant = await getContractApplicant(workspaceId, id);
        if (!active) return;
        if (!applicant) {
          setError("Fiche d’identification introuvable.");
          return;
        }
        setPerson(applicant);
        setPhone(applicant.phone ?? "");
      } catch {
        if (active) setError("Impossible de charger le numéro de téléphone.");
      }
    }
    void load();
    return () => { active = false; };
  }, [id, workspaceId]);

  const changed = person && phone.trim() !== (person.phone ?? "").trim();
  function save(event: FormEvent) {
    event.preventDefault();
    if (!person || !changed || update.isPending) return;
    setError("");
    update.mutate({
      workspaceId, oldNif: person.id, telephone: phone.trim() || null,
      expectedIdentity: { nif: person.nif, ninu: person.ninu, phone: person.phone }
    }, {
      onSuccess: onClose,
      onError: cause => setError(cause.message || "Impossible d’enregistrer le numéro.")
    });
  }

  return <ListDialog title={`Téléphone · ${contract.firstName} ${contract.lastName}`} busy={update.isPending} onClose={onClose}>
    <form onSubmit={save}>
      <div className="lists-dialog-body">
        {person && <input className="input" type="tel" aria-label="Téléphone" autoFocus autoComplete="off"
          value={phone} disabled={update.isPending} onChange={event => setPhone(event.target.value)} />}
        {!person && !error && <span role="status">Chargement…</span>}
        {error && <p className="lists-error" role="alert">{error}</p>}
      </div>
      <footer className="lists-dialog-footer">
        <button type="button" className="btn btn-outline" disabled={update.isPending} onClick={onClose}>Annuler</button>
        <button type="submit" className="btn btn-primary" disabled={update.isPending || !changed}>Enregistrer</button>
      </footer>
    </form>
  </ListDialog>;
}
