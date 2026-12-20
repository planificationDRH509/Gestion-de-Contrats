import { nifPrefixWarning } from "./contractImport";

type SwapProps = {
  onSwap: (values: { nif: string; ninu: string }) => void;
  disabled?: boolean;
};

export function NifSwapButton({ onSwap, disabled }: { onSwap: () => void; disabled?: boolean }) {
  return <button type="button" className="list-inline-action" disabled={disabled}
    onMouseDown={event => event.preventDefault()} onClick={onSwap}>Intervertir</button>;
}

export function NifPrefixWarning({ nif, ninu, onSwap, disabled }: SwapProps & { nif: string; ninu?: string | null }) {
  const warning = nifPrefixWarning(nif, ninu);
  if (!warning) return null;
  const { message, swap } = warning;
  return <div className="contract-mandate-warning no-print" role="status">
    <span className="material-symbols-rounded" aria-hidden="true">warning</span>
    <span>{message} {swap && <NifSwapButton disabled={disabled} onSwap={() => onSwap(swap)} />}</span>
  </div>;
}
