import { Undo2 } from "lucide-react";

export function PrintStepUndo({ undo, isPending, isError }: {
  undo?: () => void;
  isPending: boolean;
  isError: boolean;
}) {
  return <>
    {isError && <span role="alert" className="no-print">Échec du changement d’étape.</span>}
    {undo && (
      <button type="button" className="btn btn-outline print-step-undo no-print" onClick={undo} disabled={isPending}>
        <Undo2 size={17} aria-hidden="true" />
        Annuler le changement d’étape
      </button>
    )}
  </>;
}
