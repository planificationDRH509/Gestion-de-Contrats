import { useState, useRef, useEffect, useMemo, useId, useLayoutEffect, type ReactNode } from 'react';

export interface MultiSelectDropdownProps {
  label: string;
  options: string[];
  selectedValues: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
  compactPlaceholder?: string;
  searchable?: boolean;
  fullWidth?: boolean;
  toolbarIcon?: string;
  disabled?: boolean;
  displayValue?: string;
  getOptionLabel?: (value: string) => string;
  allOptionsLabel?: string;
}

function normalizeSearch(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('fr')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const defaultOptionLabel = (value: string) => value;

export type MultiSelectOptionsProps = Pick<MultiSelectDropdownProps,
  "label" | "options" | "selectedValues" | "onChange" | "getOptionLabel" | "allOptionsLabel" | "searchable"
> & {
  compactActions?: boolean;
  columns?: 2 | 4;
  fullWidthFirstOption?: string;
  getOptionSearchText?: (value: string) => string;
  renderOption?: (value: string) => ReactNode;
  renderOptions?: (visible: string[], render: (value: string) => ReactNode) => ReactNode;
};

function useSelection(options: string[], selectedValues: string[]) {
  const uniqueOptions = useMemo(() => [...new Set(options)], [options]);
  const selected = useMemo(() => new Set(selectedValues), [selectedValues]);
  return { uniqueOptions, selected };
}

export function MultiSelectDropdown({ label, options, selectedValues, onChange, placeholder, compactPlaceholder, searchable = false, fullWidth = false, toolbarIcon, disabled = false, displayValue, getOptionLabel = defaultOptionLabel, allOptionsLabel = "Toutes" }: MultiSelectDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const lastScroll = useRef(0);
  const menuId = useId();
  const { uniqueOptions, selected } = useSelection(options, selectedValues);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const trigger = triggerRef.current;
    if (!isOpen || !menu || !trigger) return;
    // Top layer keeps the menu out of scrolling and clipped toolbar containers.
    if (menu.showPopover) {
      menu.setAttribute("popover", "manual");
      menu.showPopover();
    }
    const viewport = window.visualViewport;
    const place = () => {
      const rect = trigger.getBoundingClientRect();
      const top = (viewport?.offsetTop ?? 0) + 8;
      const bottom = top + (viewport?.height ?? window.innerHeight) - 16;
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const available = (viewport?.width ?? window.innerWidth) - 16;
      const width = Math.min(available, Math.max(360, rect.width));
      const below = bottom - rect.bottom - 6;
      const above = rect.top - top - 6;
      const upwards = below < 400 && above > below;
      const height = Math.min(484, bottom - top, Math.max(220, upwards ? above : below));
      const anchor = upwards ? rect.top - 6 : rect.bottom + 6;
      menu.style.width = width + "px";
      menu.style.left = Math.max(left, Math.min(rect.left, left + available - width)) + "px";
      menu.style.maxHeight = height + "px";
      menu.style.top = upwards ? "auto" : Math.max(top, Math.min(anchor, bottom - height)) + "px";
      menu.style.bottom = upwards ? window.innerHeight - Math.min(bottom, Math.max(anchor, top + height)) + "px" : "auto";
    };
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && menu.contains(event.target)) return;
      place();
    };
    place();
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", place);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [isOpen, disabled]);

  useEffect(() => {
    if (!isOpen) return;
    if (disabled) { setIsOpen(false); return; }
    function closeOutside(event: Event) {
      const field = containerRef.current;
      const target = event.target;
      if (!field || !(target instanceof Node) || field.contains(target)) return;
      // A label click can briefly focus the enclosing <main> before its checkbox.
      if (event.type === "focusin" && target.contains(field)) return;
      setIsOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [isOpen, disabled]);

  const shortPlaceholder = !displayValue && !selectedValues.length ? compactPlaceholder : undefined;
  const displayText = useMemo(() => {
    if (selectedValues.length === 0) return placeholder;
    if (uniqueOptions.length > 0 && selectedValues.length === uniqueOptions.length && uniqueOptions.every(value => selected.has(value))) return allOptionsLabel;
    if (selectedValues.length <= 2) return selectedValues.map(getOptionLabel).join(", ");
    return `${selectedValues.length} sélectionné(s)`;
  }, [selected, selectedValues, uniqueOptions, placeholder, getOptionLabel, allOptionsLabel]);

  return (
    <div ref={containerRef} className="multi-select-field" style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}
      onKeyDown={event => {
        if (event.key === 'Escape' && isOpen) {
          event.preventDefault();
          event.stopPropagation();
          setIsOpen(false);
          triggerRef.current?.focus({ preventScroll: true });
        }
      }}
    >
      {!toolbarIcon && !compactPlaceholder && <label style={{ fontSize: '13px', color: 'var(--ink-muted)', fontWeight: 600 }}>{label}</label>}
      <button
        ref={triggerRef}
        disabled={disabled}
        type="button"
        onMouseDown={event => { if (isOpen && event.button === 0) event.preventDefault(); }}
        onClick={event => {
          if (isOpen) event.currentTarget.focus({ preventScroll: true });
          setIsOpen(open => !open);
        }}
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-label={toolbarIcon || shortPlaceholder ? `${label}: ${displayText}` : undefined}
        aria-description={compactPlaceholder && !shortPlaceholder ? label : undefined}
        title={toolbarIcon ? displayText : compactPlaceholder ? `${label}: ${displayValue ?? displayText}` : undefined}
        className={toolbarIcon ? `toolbar-action-button ${selectedValues.length > 0 ? "active" : ""}` : "accent-select"}
        style={toolbarIcon ? undefined : {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          height: '38px',
          minWidth: fullWidth ? 0 : '220px',
          maxWidth: fullWidth ? '100%' : '300px',
          width: fullWidth ? '100%' : undefined,
          textAlign: 'left',
          background: 'var(--surface-card)',
          border: '1px solid var(--border)',
          borderRadius: '14px',
          padding: '0 16px',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.5 : undefined,
          color: selectedValues.length > 0 ? 'var(--ink)' : 'var(--ink-muted)',
          fontSize: '13.5px',
          fontWeight: selectedValues.length > 0 ? '700' : '500',
          transition: 'all 0.25s ease'
        }}
      >
        {toolbarIcon && <span className="material-symbols-rounded" aria-hidden="true">{toolbarIcon}</span>}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginRight: toolbarIcon ? undefined : '8px' }}>
          {displayValue ?? (toolbarIcon ? label : shortPlaceholder ?? displayText)}
        </span>
        {!toolbarIcon && <span className="material-symbols-rounded" style={{ fontSize: '18px', color: 'var(--ink-muted)' }}>
          {isOpen ? 'expand_less' : 'expand_more'}
        </span>}
      </button>

      {isOpen && !disabled && (
        <OptionsList
          menu={{ id: menuId, ref: menuRef, lastScroll }}
          label={label} uniqueOptions={uniqueOptions} selected={selected} selectedValues={selectedValues}
          onChange={onChange} searchable={searchable || uniqueOptions.length >= 8}
          getOptionLabel={getOptionLabel} allOptionsLabel={allOptionsLabel}
        />
      )}
    </div>
  );
}

export function MultiSelectOptions({ options, ...props }: MultiSelectOptionsProps) {
  const selection = useSelection(options, props.selectedValues);
  return <OptionsList {...props} {...selection} />;
}

type OptionsListProps = Omit<MultiSelectOptionsProps, "options"> & ReturnType<typeof useSelection> & {
  menu?: {
    id: string;
    ref: React.RefObject<HTMLDivElement>;
    lastScroll: React.MutableRefObject<number>;
  };
};

function OptionsList({
  label, uniqueOptions, selected, selectedValues, onChange, searchable, compactActions, columns, fullWidthFirstOption,
  getOptionLabel = defaultOptionLabel, getOptionSearchText = getOptionLabel, renderOption, renderOptions, allOptionsLabel = "Toutes", menu
}: OptionsListProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [checkedOnly, setCheckedOnly] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const localScroll = useRef(0);
  const lastScroll = menu?.lastScroll ?? localScroll;
  const canSearch = searchable ?? uniqueOptions.length >= 8;
  const tokens = useMemo(() => normalizeSearch(searchQuery).split(/\s+/).filter(Boolean), [searchQuery]);
  const visibleOptions = useMemo(() => {
    if (!checkedOnly && !tokens.length) return uniqueOptions;
    return uniqueOptions.filter(option => {
      if (checkedOnly && !selected.has(option)) return false;
      if (!tokens.length) return true;
      const normalizedOption = normalizeSearch(getOptionSearchText(option));
      return tokens.every(token => normalizedOption.includes(token));
    });
  }, [uniqueOptions, tokens, checkedOnly, selected, getOptionSearchText]);

  // A parent popover may still be hidden until its layout effect has run.
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = lastScroll.current;
    if (!window.matchMedia?.("(pointer: coarse)").matches) searchRef.current?.focus({ preventScroll: true });
  }, [lastScroll]);

  useLayoutEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = checkedOnly || searchQuery ? 0 : lastScroll.current;
    }
  }, [checkedOnly, searchQuery, lastScroll]);

  useEffect(() => {
    if (selected.size === 0) setCheckedOnly(false);
  }, [selected]);

  const toggleOption = (value: string) => {
    if (selected.has(value)) {
      onChange(selectedValues.filter(v => v !== value));
    } else {
      onChange([...selectedValues, value]);
    }
  };

  const selectAll = () => {
    onChange([...new Set([...selectedValues, ...visibleOptions])]);
  };

  const selectNone = () => {
    const visible = new Set(visibleOptions);
    onChange(tokens.length ? selectedValues.filter(value => !visible.has(value)) : []);
  };

  const fullRow = fullWidthFirstOption !== undefined && visibleOptions[0] === fullWidthFirstOption;
  function renderChoice(option: string) {
    const text = getOptionLabel(option);
    return (
      <label key={option} style={fullRow && option === fullWidthFirstOption ? { gridColumn: "1 / -1" } : undefined}>
        <input type="checkbox" aria-label={renderOption ? text : undefined}
          checked={selected.has(option)} onChange={() => toggleOption(option)} />
        {renderOption ? renderOption(option) :
          <span title={text} style={{ overflowWrap: 'anywhere', lineHeight: 1.4 }}>{text}</span>}
      </label>
    );
  }

  return (
    <div ref={menu?.ref} id={menu?.id} className={menu ? "multi-select-menu" : "multi-select-content"}
      role="group" aria-label={label}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter" && event.target === searchRef.current && visibleOptions.length === 1) {
          event.preventDefault();
          toggleOption(visibleOptions[0]);
          return;
        }
        const horizontal = columns && listRef.current?.contains(event.target as Node)
          && (event.key === "ArrowRight" || event.key === "ArrowLeft");
        if (!horizontal && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const inputs = listRef.current?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
        if (!inputs?.length) return;
        event.preventDefault();
        const index = Array.from(inputs).indexOf(event.target as HTMLInputElement);
        const step = horizontal || (fullRow && index === 0) ? 1 : columns ?? 1;
        if (index >= 0 && index < (fullRow ? 1 : step) && event.key === "ArrowUp" && searchRef.current) {
          searchRef.current.focus({ preventScroll: true });
          return;
        }
        const forward = event.key === "ArrowDown" || event.key === "ArrowRight";
        const next = forward ? (index < 0 ? 0 : Math.min(index + step, inputs.length - 1))
          : index < 0 ? inputs.length - 1 : Math.max(index - step, 0);
        inputs[next].focus({ preventScroll: true });
        inputs[next].parentElement?.scrollIntoView?.({ block: "nearest" });
      }}>
      {canSearch && (
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <span
            className="material-symbols-rounded"
            aria-hidden="true"
            style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', fontSize: '18px', color: 'var(--ink-muted)', pointerEvents: 'none' }}
          >
            search
          </span>
          <input
            type="search"
            className="input"
            value={searchQuery}
            onChange={event => setSearchQuery(event.target.value)}
            placeholder="Rechercher…"
            aria-label={`Rechercher dans ${label}`}
            autoComplete="off"
            ref={searchRef}
            style={{ height: '36px', minHeight: '36px', padding: '6px 10px 6px 34px', borderRadius: '10px', fontSize: '13px' }}
          />
        </div>
      )}

      {!compactActions && (
        <div className="multi-select-actions">
          <button type="button" onClick={selectAll} disabled={!visibleOptions.length || checkedOnly}>
            {allOptionsLabel}
          </button>
          <button type="button" onClick={selectNone}>Aucun</button>
          <button type="button" className="multi-select-checked" aria-pressed={checkedOnly}
            aria-label="Afficher la sélection" title="Afficher la sélection" disabled={!selected.size}
            onClick={() => setCheckedOnly(value => !value)}>
            <span className="material-symbols-rounded" aria-hidden="true">check_box</span>
            {selected.size}
          </button>
        </div>
      )}
      <div className={columns ? "multi-select-options multi-select-grid" : "multi-select-options"}
        style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
        ref={listRef} onScroll={event => {
          if (!searchQuery && !checkedOnly) lastScroll.current = event.currentTarget.scrollTop;
        }}>
        {visibleOptions.length === 0 && (
          <div role="status" style={{ padding: '8px 10px', color: 'var(--ink-muted)', fontSize: '13px' }}>Aucun résultat</div>
        )}
        {renderOptions ? renderOptions(visibleOptions, renderChoice) : visibleOptions.map(renderChoice)}
      </div>
    </div>
  );
}
