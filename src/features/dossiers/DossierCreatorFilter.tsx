import { useId, useMemo, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import type { Dossier } from "../../data/types";
import { useAuth } from "../auth/auth";
import { useAppUsers } from "../auth/usersApi";
import { DossierDialog } from "./DossierDialog";
import "./dossierPicker.css";

type Choice = { mode: "all" | "mine" } | { mode: "user"; userId: string };

function readChoice(key: string): Choice {
  try {
    const choice = JSON.parse(localStorage.getItem(key) ?? "null");
    if (choice?.mode === "all" || choice?.mode === "mine") return { mode: choice.mode };
    if (choice?.mode === "user" && typeof choice.userId === "string" && choice.userId.trim()) {
      return { mode: "user", userId: choice.userId };
    }
  } catch { /* Use the first-visit default if the preference cannot be read. */ }
  return { mode: "mine" };
}

export function useDossierCreatorFilter(workspaceId: string, userId: string) {
  const key = "dossier-creator:v1:" + JSON.stringify([workspaceId, userId]);
  const [saved, setSaved] = useState(() => ({ key, choice: readChoice(key) }));
  const choice = saved.key === key ? saved.choice : readChoice(key);

  function select(next: Choice) {
    setSaved({ key, choice: next });
    if (!workspaceId || !userId) return;
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { /* Keep the choice in memory when storage is disabled. */ }
  }

  function creatorFor(filter: Choice) {
    return filter.mode === "user" ? filter.userId : filter.mode === "mine" ? userId : null;
  }
  function includes(folder: Dossier, filter = choice) {
    const id = creatorFor(filter);
    return id === null || folder.createdBy === id;
  }
  return { choice, creatorId: creatorFor(choice), select, includes };
}

const fallback = (id: string) => "Utilisateur " + id.slice(0, 8);
const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

export function DossierCreatorFilter({ dossiers, choice, onChange }: {
  dossiers: Dossier[];
  choice: Choice;
  onChange: (next: Choice) => void;
}) {
  const { user } = useAuth();
  const { data: users } = useAppUsers();
  const labelId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const creators = useMemo(() => {
    const directory = new Map(users?.map(u => [u.id, { name: u.fullName?.trim() || u.username, username: u.username }]));
    if (user && !directory.has(user.id)) {
      directory.set(user.id, { name: user.name || user.username, username: user.username });
    }
    const ids = new Set(dossiers.map(d => d.createdBy).filter((id): id is string => Boolean(id)));
    const entries = Array.from(ids, id => ({
      id, name: directory.get(id)?.name || fallback(id), username: directory.get(id)?.username
    }));
    const names = new Set<string>();
    const duplicates = new Set<string>();
    for (const { name } of entries) {
      if (names.has(name)) duplicates.add(name);
      names.add(name);
    }
    return entries.map(({ id, name, username }) => ({
      id, label: duplicates.has(name) ? name + (username ? " (@" + username + ")" : " (" + id + ")") : name,
      search: normalize(name + " " + (username ?? ""))
    })).sort((a, b) => a.label.localeCompare(b.label, "fr"));
  }, [dossiers, users, user]);
  const label = choice.mode === "user"
    ? creators.find(c => c.id === choice.userId)?.label ?? fallback(choice.userId)
    : undefined;
  const search = normalize(query);
  const matches = creators.filter(c => c.search.includes(search));

  return <>
    <div role="group" aria-label="Filtrer par créateur" className="dx-creator">
      <button type="button" aria-pressed={choice.mode === "all"} onClick={() => onChange({ mode: "all" })}>
        Tous les dossiers
      </button>
      <button type="button" aria-pressed={choice.mode === "mine"} onClick={() => onChange({ mode: "mine" })}>
        Mes dossiers
      </button>
      <button type="button" aria-pressed={choice.mode === "user"} aria-label="Par utilisateur"
        aria-describedby={label ? labelId : undefined} title={label} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => { setQuery(""); setOpen(true); }}>
        <span>Par utilisateur{label && <small id={labelId}>{label}</small>}</span><ChevronDown size={14} />
      </button>
    </div>
    {open && <DossierDialog title="Créateur du dossier" onClose={() => setOpen(false)}>
      <div className="dossier-picker dx-creators">
        <label className="dossier-picker-search">
          <Search size={16} />
          <input type="search" aria-label="Rechercher un utilisateur" placeholder="Rechercher un utilisateur…"
            autoComplete="off" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <div className="dossier-picker-results">
          {matches.map(c => {
            const selected = choice.mode === "user" && c.id === choice.userId;
            return <button key={c.id} type="button" className="dossier-picker-row" aria-pressed={selected}
              onClick={() => { setOpen(false); onChange({ mode: "user", userId: c.id }); }}>
              <span>{c.label}</span>{selected && <Check size={17} />}
            </button>;
          })}
          {!matches.length && <div className="dossier-picker-empty">Aucun résultat</div>}
        </div>
      </div>
    </DossierDialog>}
  </>;
}
