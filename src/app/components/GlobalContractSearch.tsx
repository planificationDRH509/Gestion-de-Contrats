import { NavigationScope, useSessionState, writeNavigation } from "../../lib/navigationState";
import { AnimatedCount, useSearchSnapshot } from "../ui/resultMotion";
import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { Contract, ContractStatus } from "../../data/types";
import { useAuth } from "../../features/auth/auth";
import { useContractsList } from "../../features/contracts/contractsApi";

const RESULT_LIMIT = 12;
const SEARCH_DELAY_MS = 180;

const STATUS_LABELS: Record<ContractStatus, string> = {
  draft: "Brouillon",
  final: "Final",
  saisie: "Saisie",
  liste: "En lot",
  correction: "Correction",
  impression_partiel: "Impression partielle",
  imprime: "Imprimé",
  signe: "Signé",
  transfere: "Transféré",
  classe: "Classé"
};

function contractIdentity(contract: Contract) {
  return contract.nif || contract.ninu || "Sans identifiant";
}

export function GlobalContractSearch() {
  const location = useLocation();
  const [origin, setOrigin] = useSessionState<string | null>("globalSearch.origin", null);
  const isOpen = origin === location.key;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleShortcut = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || !["f", "k"].includes(event.key.toLowerCase())) {
        return;
      }
      event.preventDefault();
      setOrigin(location.key);
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    };

    const open = () => setOrigin(location.key);
    window.addEventListener("contribution-open-search", open);
    window.addEventListener("keydown", handleShortcut);
    return () => {
      window.removeEventListener("keydown", handleShortcut);
      window.removeEventListener("contribution-open-search", open);
    };
  }, [location.key, setOrigin]);

  return isOpen ? <ContractSearchDialog inputRef={inputRef} onClose={() => setOrigin(null)} /> : null;
}

function ContractSearchDialog({ inputRef, onClose }: {
  inputRef: RefObject<HTMLInputElement>;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLElement>(null);
  const [query, setQuery] = useSessionState("globalSearch.query", "");
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const [activeIndex, setActiveIndex] = useSessionState("globalSearch.index", 0);

  const normalizedQuery = debouncedQuery.trim();
  const result = useContractsList(
    {
      workspaceId: user?.workspaceId ?? "",
      query: normalizedQuery || undefined,
      sort: "createdAt_desc",
      page: 1,
      pageSize: RESULT_LIMIT
    },
    { enabled: Boolean(user?.workspaceId) && Boolean(normalizedQuery) }
  );
  const hasQuery = Boolean(query.trim());
  const waitingForDebounce = query.trim() !== normalizedQuery;
  const { data, pending } = useSearchSnapshot(result, query.trim(), user?.workspaceId + "/" + user?.id, waitingForDebounce);
  const { isFetching, isError } = result;
  const results = useMemo(() => data?.items ?? [], [data?.items]);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const main = document.querySelector<HTMLElement>(".main");
    const previousOverflow = main?.style.overflow;
    if (main) main.style.overflow = "hidden";
    const timeout = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(timeout);
      if (main) main.style.overflow = previousOverflow ?? "";
      previousFocus?.focus();
    };
  }, [inputRef]);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedQuery(query), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timeout);
  }, [query]);

  useEffect(() => {
    if (!pending && results.length && activeIndex >= results.length) setActiveIndex(0);
  }, [activeIndex, pending, results.length, setActiveIndex]);

  useEffect(() => {
    document.getElementById(`global-contract-result-${results[activeIndex]?.id}`)?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, results]);

  const scope = useContext(NavigationScope);
  const openContract = (contract: Contract) => {
    if (scope) writeNavigation(scope + "globalSearch.index", results.indexOf(contract));
    navigate(`/app/contrats/${contract.id}`);
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }

    if (!hasQuery || pending || isFetching || isError || results.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % results.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => (current - 1 + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      openContract(results[Math.min(activeIndex, results.length - 1)]);
    }
  };

  return (
    <div className="global-contract-search-layer" role="presentation" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        className="global-contract-search"
        onKeyDown={(event) => {
          if (event.key === "Escape") { event.stopPropagation(); onClose(); }
          if (event.key !== "Tab") return;
          const items = dialogRef.current?.querySelectorAll<HTMLElement>('input, button:not([disabled]):not([role="option"])');
          if (!items?.length) return;
          const first = items[0], last = items[items.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }}
        role="dialog"
        aria-modal="true"
        aria-label="Recherche rapide de contrats"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="global-contract-search-input-row">
          <span className="material-symbols-rounded" aria-hidden="true">search</span>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
            onKeyDown={handleInputKeyDown}
            placeholder="Nom, NIF, NINU, poste, affectation ou année fiscale…"
            aria-label="Rechercher un contrat"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="global-contract-search-results"
            aria-activedescendant={!waitingForDebounce && !isFetching && hasQuery && results[activeIndex] ? `global-contract-result-${results[activeIndex].id}` : undefined}
            autoComplete="off"
          />
          {(isFetching || waitingForDebounce) && hasQuery ? (
            <span className="material-symbols-rounded global-contract-search-spinner" aria-label="Recherche en cours">progress_activity</span>
          ) : null}
          <button type="button" className="global-contract-search-close" onClick={onClose} aria-label="Fermer la recherche">
            <span className="material-symbols-rounded" aria-hidden="true">close</span>
          </button>
        </div>

        <div id="global-contract-search-results" className="global-contract-search-results" role="listbox" aria-label="Contrats trouvés" aria-busy={waitingForDebounce || isFetching}>
          {!hasQuery ? (
            <div className="global-contract-search-help">
              <span className="material-symbols-rounded" aria-hidden="true">manage_search</span>
              <p>Recherchez dans tous les contrats par identité, fonction, affectation ou année fiscale.</p>
            </div>
          ) : isError && !waitingForDebounce ? (
            <div className="global-contract-search-state" role="alert">La recherche est momentanément indisponible.</div>
          ) : !waitingForDebounce && !isFetching && results.length === 0 ? (
            <div className="global-contract-search-state">Aucun contrat trouvé pour « {query.trim()} ».</div>
          ) : (
            results.map((contract, index) => (
              <button
                key={contract.id}
                id={`global-contract-result-${contract.id}`}
                type="button"
                className={`global-contract-search-result search-options-enter${index === activeIndex ? " is-active" : ""}`}
                role="option"
                tabIndex={-1}
                disabled={pending || isFetching}
                aria-selected={index === activeIndex}
                onMouseMove={() => setActiveIndex(index)}
                onClick={() => openContract(contract)}
              >
                <span className="global-contract-search-result-icon material-symbols-rounded" aria-hidden="true">description</span>
                <span className="global-contract-search-result-content">
                  <strong>{contract.firstName} {contract.lastName}</strong>
                  <span>{contractIdentity(contract)} · {contract.position || "Fonction non renseignée"}</span>
                  <span>{contract.assignment || "Affectation non renseignée"}{contract.annee_fiscale ? ` · ${contract.annee_fiscale}` : ""}</span>
                </span>
                <span className="global-contract-search-result-side">
                  <span className="global-contract-search-status">{STATUS_LABELS[contract.status]}</span>
                  <span className="material-symbols-rounded" aria-hidden="true">arrow_forward</span>
                </span>
              </button>
            ))
          )}
        </div>

        <footer className="global-contract-search-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> naviguer</span>
          <span><kbd>Entrée</kbd> ouvrir</span>
          <span><kbd>Échap</kbd> fermer</span>
          {hasQuery && data ? <strong><AnimatedCount value={data.total} /> résultat{data.total !== 1 ? "s" : ""}</strong> : null}
        </footer>
      </section>
    </div>
  );
}
