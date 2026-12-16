import { useContext, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { ContractListParams } from "../../data/types";
import { NavigationScope, writeNavigation } from "../../lib/navigationState";
import { fetchContractsList } from "./contractsApi";

export type ContractCursor = {
  params: ContractListParams;
  ids: string[];
  page: number;
  total: number;
  expanded: boolean;
  dossier?: string;
  lotId?: string;
};

export function contractViewKey(dossier?: string, lotId?: string) {
  return dossier ? "folder:" + dossier + ":" : lotId ? "lot:" + lotId + ":" : "";
}

export type ReturnRow = { id: string; page: number; moved: boolean };

export function ContractPager({ id }: { id: string }) {
  const location = useLocation();
  const cursor: ContractCursor | undefined = location.state?.cursor;
  const scope = useContext(NavigationScope);
  if (!cursor || !scope || location.state.owner !== scope || !cursor.ids.includes(id)) return null;
  const prefix = scope + contractViewKey(cursor.dossier, cursor.lotId);
  return <NavigationScope.Provider value={prefix}>
    <Pager key={id} id={id} cursor={cursor} />
  </NavigationScope.Provider>;
}

function Pager({ id, cursor }: { id: string; cursor: ContractCursor }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const scope = useContext(NavigationScope);
  const { ids, params, total, expanded, page } = cursor;
  const size = params.pageSize ?? 25;
  const index = ids.indexOf(id);
  const position = expanded ? index : (page - 1) * size + index;

  async function move(step: number) {
    const target = position + step;
    const nextPage = Math.floor(target / size) + 1;
    let nextIds = ids;
    setBusy(true);
    try {
      if (!expanded && nextPage !== page) {
        const result = await fetchContractsList({ ...params, page: nextPage });
        nextIds = result.items.map(item => item.id);
      }
      if (window.history.state?.key !== location.key) return;
      const next = nextIds[expanded ? target : target % size];
      if (!next || next === id) throw new Error();
      writeNavigation(scope + "contracts.return", { id: next, page: nextPage, moved: true });
      navigate(`/app/contrats/${encodeURIComponent(next)}`, {
        replace: true,
        state: { ...location.state, cursor: { ...cursor, ids: nextIds, page: nextPage } }
      });
    } catch {
      setFailed(true);
    } finally { setBusy(false); }
  }

  return <>
    {[-1, 1].map(step => {
      const label = step < 0 ? "Contrat précédent" : "Contrat suivant";
      return <button key={step} type="button" className="btn btn-outline" title={label} aria-label={label}
        disabled={busy || position + step < 0 || position + step >= total} onClick={() => void move(step)}>
        <span className="material-symbols-rounded" aria-hidden="true">{step < 0 ? "chevron_left" : "chevron_right"}</span>
      </button>;
    })}
    {failed && <span role="alert">Contrat indisponible.</span>}
  </>;
}
