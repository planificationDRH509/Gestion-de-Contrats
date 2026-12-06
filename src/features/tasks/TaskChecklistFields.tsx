import { useId, useLayoutEffect, useRef, useState } from "react";
import type { ChecklistChange, ChecklistItem } from "./taskChecklist";

export function TaskChecklist({ items, pending, disabled, onChange }: {
  items: ChecklistItem[];
  pending?: ChecklistChange;
  disabled: boolean;
  onChange: (change: ChecklistChange) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  if (!items.length) return null;
  const long = items.length > 3;
  const isChecked = (item: ChecklistItem, index: number) =>
    pending?.index === index && pending.label === item.label ? pending.checked : item.checked;
  const next = items.findIndex((item, index) => !isChecked(item, index));
  const completed = items.filter(isChecked).length;
  return (
    <div className="task-checklist">
      {long && <button type="button" className="task-checklist-toggle" aria-expanded={expanded} aria-controls={listId}
        aria-label={`${expanded ? "Replier" : "Déplier"} la liste à cocher, ${completed} sur ${items.length}`}
        onClick={() => setExpanded(!expanded)}>
        <span className="material-symbols-rounded" aria-hidden="true">checklist</span>
        {completed} sur {items.length}
        <span className="material-symbols-rounded" aria-hidden="true">{expanded ? "expand_less" : "expand_more"}</span>
      </button>}
      <ul id={listId} aria-label="Liste à cocher">
      {items.map((item, index) => (!long || expanded || index === next) && (
        <li key={item.key}>
          <label>
            <input type="checkbox" checked={isChecked(item, index)} disabled={disabled}
              onChange={event => onChange({ index, label: item.label, checked: event.target.checked })} />
            <span>{item.label}</span>
          </label>
        </li>
      ))}
      </ul>
    </div>
  );
}

export function ChecklistEditor({ items, disabled, onChange }: {
  items: ChecklistItem[];
  disabled: boolean;
  onChange: (items: ChecklistItem[]) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<number | "add" | null>(null);
  useLayoutEffect(() => {
    const key = pendingFocus.current;
    if (key === "add") addButton.current?.focus();
    else if (key !== null) list.current?.querySelector<HTMLInputElement>(`[data-item-key="${key}"]`)?.focus();
    pendingFocus.current = null;
  }, [items]);

  function add(after = items.length - 1) {
    const key = items.reduce((max, item) => Math.max(max, item.key), 0) + 1;
    pendingFocus.current = key;
    onChange([...items.slice(0, after + 1), { key, label: "", checked: false }, ...items.slice(after + 1)]);
  }

  function update(key: number, patch: Partial<Pick<ChecklistItem, "checked" | "label">>) {
    onChange(items.map(item => item.key === key ? { ...item, ...patch } : item));
  }

  return (
    <div ref={list} className="task-checklist-editor">
      {items.map((item, index) => (
        <div className="task-checklist-line" key={item.key}>
          <input type="checkbox" checked={item.checked} disabled={disabled}
            aria-label={item.label || `Case ${index + 1}`} onChange={event => update(item.key, { checked: event.target.checked })} />
          <input type="text" className="input" data-item-key={item.key} value={item.label}
            aria-label={`Élément ${index + 1}`} placeholder="Élément à cocher" maxLength={10000} disabled={disabled}
            onChange={event => update(item.key, { label: event.target.value })}
            onKeyDown={event => {
              if (event.key !== "Enter" || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (item.label.trim()) add(index);
            }}
          />
          <button type="button" className="task-icon-button" disabled={disabled} aria-label={`Retirer l’élément ${index + 1}`}
            onClick={() => {
              pendingFocus.current = items[index + 1]?.key ?? items[index - 1]?.key ?? "add";
              onChange(items.filter(row => row.key !== item.key));
            }}>
            <span className="material-symbols-rounded" aria-hidden="true">close</span>
          </button>
        </div>
      ))}
      <button type="button" ref={addButton} className="btn btn-outline" disabled={disabled} onClick={() => add()}>
        <span className="material-symbols-rounded" aria-hidden="true">checklist</span>
        {items.length ? "Ajouter un élément" : "Liste à cocher"}
      </button>
    </div>
  );
}
