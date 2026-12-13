import "./AutocompleteField.css";
import { FloatingOverlay } from "./FloatingOverlay";
import { memo, useCallback, useEffect, useId, useRef, useState, useMemo } from "react";
import {
  getPinnedChoices,
  getRecentChoices,
  recordRecentChoice,
  togglePinnedChoice
} from "../../data/local/suggestionsDb";

export type AutocompleteItem = {
  id: string;
  label: string;
  sublabel?: string;
  /** Small context-specific adjustment applied after the standard ranking signals. */
  rankingBoost?: number;
};

type AutocompleteDisplayItem = AutocompleteItem & {
  isCustom?: boolean;
  isFeatured?: boolean;
  isRecent?: boolean;
  matchStart?: number;
  matchLength?: number;
};

type SearchCandidate = {
  item: AutocompleteItem;
  label: string;
  words: string[];
  key: string;
  isFeatured: boolean;
};

type AutocompleteInputElement = HTMLInputElement | HTMLTextAreaElement;

interface AutocompleteFieldProps {
  value: string;
  onChange: (value: string) => void;
  onSelect?: (item: AutocompleteItem) => void;
  /** Called after selection so the parent can move focus to the next field */
  onAfterSelect?: () => void;
  items: AutocompleteItem[] | (() => AutocompleteItem[]);
  placeholder?: string;
  /** Accessible name when the field intentionally has no visible label. */
  ariaLabel?: string;
  ariaDescribedBy?: string;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  name?: string;
  /** Whether to show all items when the field is focused even if empty */
  showAllOnFocus?: boolean;
  /** Error styling */
  hasError?: boolean;
  /** Max shortcuts shown (Ctrl+1…Ctrl+9, then Ctrl+0). Defaults to 10. */
  maxShortcuts?: number;
  /** Featured item (last chosen value) to show at the top */
  featuredItem?: AutocompleteItem;
  /** Category for pinning, e.g. "address". If provided, shows pin icons. */
  pinCategory?: string;
  /** Optional blur handler for parent autosave workflows. */
  onBlur?: (event: React.FocusEvent<AutocompleteInputElement>) => void;
  /** Optional keydown handler from parent. */
  onKeyDown?: (event: React.KeyboardEvent<AutocompleteInputElement>) => void;
  /** Allow long values to wrap onto multiple lines. */
  multiline?: boolean;
  /** Disable internal ArrowUp/ArrowDown handling (useful for spreadsheet navigation). */
  enableArrowNavigationInMenu?: boolean;
  /** Optional row key used by spreadsheet keyboard navigation. */
  dataSheetRow?: string;
  /** Optional column index used by spreadsheet keyboard navigation. */
  dataSheetCol?: number;
  /** Suggest existing values as the user edits in place, keeping focus on the field. */
  inlineEdit?: {
    original: string;
    inputRef: (input: HTMLInputElement | null) => void;
    alternatives?: AutocompleteItem[];
    placement?: "top" | "bottom";
  };
}

function normalize(str: string): string {
  if (!str) return "";
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function prepareCandidate(item: AutocompleteItem): SearchCandidate {
  const label = normalize(item.label);
  return {
    item, label,
    words: label.split(/[\s\-']/),
    key: `${label}\u0000${normalize(item.sublabel ?? "")}`,
    isFeatured: false
  };
}

function renderHighlightedLabel(item: AutocompleteDisplayItem) {
  if (item.isCustom || item.matchStart === undefined || item.matchStart < 0 || !item.matchLength) {
    return item.label;
  }

  const before = item.label.slice(0, item.matchStart);
  const match = item.label.slice(item.matchStart, item.matchStart + item.matchLength);
  const after = item.label.slice(item.matchStart + item.matchLength);

  return (
    <>
      {before}
      <mark>{match}</mark>
      {after}
    </>
  );
}

const AutocompleteOption = memo(function AutocompleteOption({
  item, index, optionId, shortcutKey, active, pinned, pinCategory, onChoose, onHighlight
}: {
  item: AutocompleteDisplayItem;
  index: number;
  optionId?: string;
  shortcutKey: number | null;
  active: boolean;
  pinned: boolean;
  pinCategory?: string;
  onChoose: (item: AutocompleteDisplayItem) => void;
  onHighlight: (index: number) => void;
}) {
  const isFeatured = Boolean(item.isFeatured);
  return (
    <div
      id={optionId}
      role="option"
      aria-selected={active}
      className={`autocomplete-item search-options-enter${active ? " active" : ""}${isFeatured ? " featured" : ""}${item.isCustom ? " custom" : ""}`}
      onMouseEnter={() => onHighlight(index)}
      onMouseDown={(e) => {
        e.preventDefault();
        onChoose(item);
      }}
    >
      {shortcutKey !== null && (
        <span className={`autocomplete-shortcut ${isFeatured ? "featured" : ""}`}>Ctrl+{shortcutKey}</span>
      )}

      <span className="autocomplete-item-label">
        {isFeatured && <strong style={{ color: "var(--accent)", marginRight: "8px" }}>Dernier:</strong>}
        {item.isCustom && <strong style={{ color: "var(--accent)", marginRight: "8px" }}>Utiliser:</strong>}
        {renderHighlightedLabel(item)}
      </span>

      {(item.sublabel || (item.isRecent && !isFeatured && !item.isCustom)) && (
        <span className="autocomplete-item-sublabel">
          {item.sublabel || "Récent"}
        </span>
      )}

      {pinCategory && !isFeatured && !item.isCustom && (
        <button
          type="button"
          className={`autocomplete-pin-btn ${pinned ? "active" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            togglePinnedChoice(pinCategory, item.id);
          }}
          title={pinned ? "Désépingler" : "Épingler"}
        >
          <span className="material-symbols-rounded" style={{ fontSize: 18 }}>
            push_pin
          </span>
        </button>
      )}
    </div>
  );
});

export function AutocompleteField({
  value,
  onChange,
  onSelect,
  onAfterSelect,
  items,
  placeholder,
  ariaLabel,
  ariaDescribedBy,
  disabled,
  className = "input",
  style,
  name,
  showAllOnFocus = true,
  hasError = false,
  maxShortcuts = 10,
  featuredItem,
  pinCategory,
  onBlur,
  onKeyDown,
  enableArrowNavigationInMenu = true,
  dataSheetRow,
  dataSheetCol,
  inlineEdit,
  multiline = false,
}: AutocompleteFieldProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [choicesVersion, setChoicesVersion] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<AutocompleteInputElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const inline = Boolean(inlineEdit);

  const q = open ? normalize(value) : "";
  const alternatives = inlineEdit && value === inlineEdit.original ? inlineEdit.alternatives : undefined;
  const canSuggest = inlineEdit ? q.length >= 2 && value !== inlineEdit.original : q || showAllOnFocus;
  const activeItems = open && canSuggest ? items : undefined;

  useEffect(() => {
    if (!open || !pinCategory) return;
    const update = () => setChoicesVersion(version => version + 1);
    window.addEventListener("contribution_pinned_updated", update);
    window.addEventListener("contribution_recent_updated", update);
    return () => {
      window.removeEventListener("contribution_pinned_updated", update);
      window.removeEventListener("contribution_recent_updated", update);
    };
  }, [open, pinCategory]);

  const pinnedIds = useMemo(
    () => new Set(open && pinCategory ? getPinnedChoices(pinCategory) : []),
    [open, pinCategory, choicesVersion]
  );
  const recentIds = useMemo(
    () => open && pinCategory ? getRecentChoices(pinCategory) : [],
    [open, pinCategory, choicesVersion]
  );

  const candidates = useMemo(() => {
    if (!activeItems) return [];
    const items = typeof activeItems === "function" ? activeItems() : activeItems;
    const prepared = items.map(prepareCandidate);
    if (featuredItem) {
      const featured = prepareCandidate(featuredItem);
      featured.isFeatured = true;
      let found = false;
      for (const candidate of prepared) {
        if (candidate.item.id === featuredItem.id || candidate.key === featured.key) {
          candidate.isFeatured = true;
          found = true;
        }
      }
      if (!found) prepared.push(featured);
    }
    return prepared;
  }, [activeItems, featuredItem]);

  const visibleItems = useMemo<AutocompleteDisplayItem[]>(() => {
    if (alternatives?.length) return alternatives;
    if (!activeItems) return [];
    const scored: { candidate: SearchCandidate; score: number; matchStart: number; isRecent: boolean }[] = [];
    let exactMatch = false;
    for (const candidate of candidates) {
      const { item, label, words, isFeatured } = candidate;
      if (inline && item.label === value.trim() && !("salaryNumber" in item)) continue;
      const matchStart = q ? label.indexOf(q) : -1;
      if (q && matchStart < 0) continue;
      if (q && label === q) exactMatch = true;

      let score = pinnedIds.has(item.id) ? 1000 : 0;
      if (matchStart === 0) score += 500;
      else if (q && words.some(word => word.startsWith(q))) score += 350;
      else if (q) score += 150 - Math.min(matchStart, 100);
      const recentIndex = recentIds.indexOf(item.id);
      const isRecent = recentIndex >= 0;
      if (isRecent) score += 8 - recentIndex;
      if (isFeatured && !q) score += 2000;
      score += item.rankingBoost ?? 0;
      score -= item.label.length / 100;
      scored.push({ candidate, score, matchStart, isRecent });
    }

    scored.sort((a, b) => b.score - a.score);
    const seen = new Set<string>();
    const result: AutocompleteDisplayItem[] = [];
    for (const { candidate, matchStart, isRecent } of scored) {
      // Salary variants can share a label. Keep the highest ranking item for each label and sublabel.
      if (seen.has(candidate.key)) continue;
      seen.add(candidate.key);
      result.push({
        ...candidate.item, isFeatured: candidate.isFeatured, isRecent, matchStart, matchLength: q.length
      });
      if (inline && result.length === 8) break;
    }
    if (!inline && q && !exactMatch) {
      result.push({ id: `__custom_${q}`, label: value.trim(), sublabel: "Nouvelle valeur", isCustom: true });
    }
    return result;
  }, [activeItems, candidates, pinnedIds, recentIds, q, value, inline, alternatives]);

  useEffect(() => {
    if (!inline || !open) return;
    const closeOnScroll = (event: Event) => {
      const input = inputRef.current;
      if (input && event.target instanceof Node && event.target !== input && event.target.contains(input)) {
        setOpen(false);
      }
    };
    document.addEventListener("scroll", closeOnScroll, true);
    return () => document.removeEventListener("scroll", closeOnScroll, true);
  }, [inline, open]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node) && !listRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  // Scroll active item into view
  useEffect(() => {
    if (activeIndex >= 0 && listRef.current) {
      const els = listRef.current.children;
      if (els[activeIndex]) {
        const item = els[activeIndex] as HTMLElement;
        const list = listRef.current;
        if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
        else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
          list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
        }
      }
    }
  }, [activeIndex]);

  const selectItem = useCallback((item: AutocompleteDisplayItem) => {
    onChange(item.label);
    if (pinCategory && !item.isCustom) {
      recordRecentChoice(pinCategory, item.id);
    }
    if (!item.isCustom) {
      onSelect?.(item);
    }
    setOpen(false);
    setActiveIndex(-1);
    if (inline) return;
    
    setTimeout(() => {
      if (onAfterSelect) {
        onAfterSelect();
        return;
      }

      const input = inputRef.current;
      if (!input) return;

      if (dataSheetRow !== undefined && dataSheetCol !== undefined) {
        const sheetFields = Array.from(
          document.querySelectorAll<HTMLElement>("[data-sheet-row][data-sheet-col]")
        );
        const nextSheetField = sheetFields.find(
          (field) =>
            field.dataset.sheetRow === dataSheetRow &&
            Number(field.dataset.sheetCol) === dataSheetCol + 1
        );
        const currentSheetIndex = sheetFields.indexOf(input);
        const nextField = nextSheetField ?? sheetFields[currentSheetIndex + 1];
        if (nextField) {
          nextField.focus();
          return;
        }
      }

      const focusableFields = Array.from(
        (input.form ?? document).querySelectorAll<HTMLElement>(
          "input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex='-1'])"
        )
      ).filter((field) => !(field instanceof HTMLInputElement && field.readOnly));
      const currentIndex = focusableFields.indexOf(input);
      focusableFields[currentIndex + 1]?.focus();
    }, 0);
  }, [onChange, onSelect, onAfterSelect, pinCategory, dataSheetRow, dataSheetCol, inline]);

  function handleKeyDown(e: React.KeyboardEvent) {
    const shortcutCodeMatch = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
    const shortcutDigit = shortcutCodeMatch
      ? Number(shortcutCodeMatch[1])
      : /^[0-9]$/.test(e.key)
        ? Number(e.key)
        : null;
    const canUseNumericShortcuts =
      e.ctrlKey &&
      !e.altKey &&
      !e.metaKey &&
      !e.shiftKey &&
      !Boolean(e.nativeEvent.isComposing);

    // The displayed order maps to Ctrl+1…Ctrl+9, then Ctrl+0 for item 10.
    if (canUseNumericShortcuts && open && visibleItems.length > 0 && shortcutDigit !== null) {
      const targetIndex = shortcutDigit === 0 ? 9 : shortcutDigit - 1;
      const shortcutLimit = Math.min(maxShortcuts, 10);
      if (targetIndex >= 0 && targetIndex < shortcutLimit && targetIndex < visibleItems.length) {
        e.preventDefault();
        selectItem(visibleItems[targetIndex]);
        return;
      }
    }

    if (!open) {
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        if (!enableArrowNavigationInMenu || visibleItems.length === 0) {
          break;
        }
        e.preventDefault();
        setActiveIndex((prev) =>
          prev < visibleItems.length - 1 ? prev + 1 : 0
        );
        break;
      case "ArrowUp":
        if (!enableArrowNavigationInMenu || visibleItems.length === 0) {
          break;
        }
        e.preventDefault();
        setActiveIndex((prev) =>
          prev > 0 ? prev - 1 : visibleItems.length - 1
        );
        break;
      case "Enter":
        if (visibleItems.length > 0) {
          e.preventDefault();
          const selectedIndex = activeIndex >= 0 && activeIndex < visibleItems.length
            ? activeIndex
            : 0;
          selectItem(visibleItems[selectedIndex]);
        }
        break;
      case "Escape":
        setOpen(false);
        setActiveIndex(-1);
        if (visibleItems.length > 0) {
          e.preventDefault();
          if (inline) e.stopPropagation();
        }
        break;
    }
  }

  const dropdown = open && visibleItems.length > 0 ? (
    <div className={alternatives?.length ? "autocomplete-dropdown has-alternatives" : "autocomplete-dropdown"} ref={listRef}
      id={inline ? listId : undefined} role={inline ? "listbox" : undefined}
      aria-label={inline ? ariaLabel : undefined}>
      {visibleItems.map((item, index) => (
        <AutocompleteOption
          key={JSON.stringify([item.id, item.label, item.sublabel])}
          item={item}
          optionId={inline ? `${listId}-${index}` : undefined}
          index={index}
          active={index === activeIndex}
          shortcutKey={index < Math.min(maxShortcuts, 10) ? (index + 1) % 10 : null}
          pinCategory={pinCategory}
          pinned={pinnedIds.has(item.id)}
          onChoose={selectItem}
          onHighlight={setActiveIndex}
        />
      ))}
    </div>
  ) : null;

  const Container = inline ? "span" : "div";
  return (
    <Container
      className="autocomplete-container"
      ref={containerRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget) && !listRef.current?.contains(event.relatedTarget)) {
          setOpen(false);
          setActiveIndex(-1);
        }
      }}
    >
      {multiline ? (
        <textarea
          ref={inputRef as React.RefObject<HTMLTextAreaElement>}
          rows={1}
          data-sheet-row={dataSheetRow}
          data-sheet-col={dataSheetCol}
          className={className}
          value={value}
          name={name}
          placeholder={placeholder}
          aria-label={ariaLabel}
          aria-describedby={ariaDescribedBy}
          disabled={disabled}
          aria-invalid={hasError || undefined}
          style={{
            ...style,
            ...(hasError ? { borderColor: "#dc2626", color: "#dc2626", backgroundColor: "rgba(220, 38, 38, 0.06)" } : {}),
          }}
          onFocus={() => {
            setOpen(true);
            setActiveIndex(0);
          }}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
            setActiveIndex(0);
          }}
          onKeyDown={(event) => {
            handleKeyDown(event);
            if (!event.defaultPrevented) {
              onKeyDown?.(event);
            }
          }}
          onBlur={onBlur}
          autoComplete="off"
        />
      ) : (
        <input
          ref={inlineEdit ? node => {
            inputRef.current = node;
            inlineEdit.inputRef(node);
          } : inputRef as React.RefObject<HTMLInputElement>}
          aria-autocomplete={inline ? "list" : undefined}
          aria-controls={inline && dropdown ? listId : undefined}
          aria-activedescendant={inline && dropdown && visibleItems[activeIndex] ? `${listId}-${activeIndex}` : undefined}
          type="text"
          data-sheet-row={dataSheetRow}
          data-sheet-col={dataSheetCol}
          className={className}
          value={value}
          name={name}
          placeholder={placeholder}
          aria-label={ariaLabel}
          aria-describedby={ariaDescribedBy}
          disabled={disabled}
          aria-invalid={hasError || undefined}
          style={{
            ...style,
            ...(hasError ? { borderColor: "#dc2626", color: "#dc2626", backgroundColor: "rgba(220, 38, 38, 0.06)" } : {}),
          }}
          onFocus={() => {
            if (inline && !alternatives?.length) return;
            setOpen(true);
            setActiveIndex(0);
          }}
          onDoubleClick={alternatives?.length ? () => {
            setOpen(true);
            setActiveIndex(0);
          } : undefined}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
            setActiveIndex(0);
          }}
          onKeyDown={(event) => {
            handleKeyDown(event);
            if (!event.defaultPrevented) {
              onKeyDown?.(event);
            }
          }}
          onBlur={onBlur}
          autoComplete="off"
        />
      )}
      {dropdown && (inline || dataSheetRow !== undefined) && inputRef.current ? (
        <FloatingOverlay
          anchor={inputRef.current}
          placement={inlineEdit?.placement}
          horizontalBoundary={inputRef.current.closest<HTMLElement>(inline ? ".contracts-row" : ".contracts-sheet-scroll")}
          className={inline ? "autocomplete-inline-overlay" : "autocomplete-sheet-overlay"}
        >
          {dropdown}
        </FloatingOverlay>
      ) : dropdown}
    </Container>
  );
}
