import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Check, ChevronLeft } from "lucide-react";
import { FloatingOverlay } from "../../app/ui/FloatingOverlay";
import { ResultRows } from "../../app/ui/resultMotion";
import { contractModificationTime } from "../../lib/contractModification";
import type { Contract, ContractListParams, ContractListResult, ContractSort } from "../../data/types";
import { fetchContractsList } from "./contractsApi";
import "./contractGroups.css";

const dateFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
type Group = { label: string; start: number };
type Section = Group | { label: null; start: number };

function groupLabel(contract: Contract, sort: ContractSort) {
  if (sort === "name_asc" || sort === "name_desc") {
    const name = contract.lastName?.trim().normalize("NFD").toLocaleUpperCase("fr");
    return name?.replace(/^Œ/, "O").replace(/^Æ/, "A").match(/^[A-Z]/)?.[0] ?? "#";
  }
  const date = new Date(sort === "modifiedAt_desc" ? contractModificationTime(contract) : contract.createdAt);
  return Number.isNaN(date.getTime()) ? "—" : dateFormat.format(date);
}

// Pins occupy rows for pagination but have no heading or menu entry.
function groupStarts(items: Contract[], { sort, pinnedIds }: Props["params"], offset = 0) {
  const sections: Section[] = [];
  if (sort === "nif_asc" || sort === "nif_desc") return { sections, groups: [] };
  for (const [index, item] of items.entries()) {
    const label = pinnedIds?.includes(item.id) ? null : groupLabel(item, sort);
    if (sections[sections.length - 1]?.label !== label) sections.push({ label, start: offset + index });
  }
  return { sections, groups: sections.filter((section): section is Group => section.label !== null) };
}

// The toolbar grows with the active filters. On phones only the roadmap bar sticks.
export function useContractGroupOffset(pageRef: RefObject<HTMLElement>, mobile: boolean, selectingPages: boolean) {
  useLayoutEffect(() => {
    const page = pageRef.current;
    const bar = page?.querySelector<HTMLElement>(selectingPages ? ".phone-roadmap-selection" : ".contracts-page-header");
    if (!page || !bar) return;
    let lastTop = NaN;
    const measure = () => {
      const style = getComputedStyle(bar);
      const top = style.position === "sticky" ? bar.getBoundingClientRect().height + parseFloat(style.top) : 0;
      // The opposing padding and margin transitions can round by 0.03px.
      // Don't invalidate the inherited styles of every card for that jitter.
      if (Math.abs(top - lastTop) < 0.0625) return;
      lastTop = top;
      page.style.setProperty("--contract-group-top", `${top}px`);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(bar);
    return () => observer?.disconnect();
  }, [pageRef, mobile, selectingPages]);
}

export function scrollToContractGroup(start: number) {
  const group = document.getElementById(`contract-group-${start}`);
  group?.querySelector("button")?.focus({ preventScroll: true });
  group?.scrollIntoView({
    block: "start",
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
  });
}

type Props = {
  data?: ContractListResult;
  params: ContractListParams & { sort: ContractSort };
  allMatches?: Contract[];
  onPageChange: (page: number, start: number) => void;
  children: ReactElement[];
  empty: ReactNode;
};

export function ContractGroupRows({ data, params, allMatches, onPageChange, children, empty }: Props) {
  const [open, setOpen] = useState<{ group: Group; anchor: HTMLButtonElement } | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const offset = data ? (data.page - 1) * data.pageSize : 0;
  const { sections, groups } = useMemo(() => groupStarts(data?.items ?? [], params, offset), [data?.items, params, offset]);

  if (!data || !groups.length) return <ResultRows empty={empty}>{children}</ResultRows>;

  return <div className="contract-groups">
    {sections.map((group, index) => {
      const { label, start } = group;
      const end = sections[index + 1]?.start ?? offset + children.length;
      const rows = children.slice(start - offset, end - offset);
      if (label === null) return <ResultRows key={start} className="contract-pinned-rows">{rows}</ResultRows>;
      const expanded = open?.group === group;
      return <section key={label + ":" + start} className="contract-group" id={`contract-group-${start}`}>
        <h2 className="contract-group-heading no-print">
          <button type="button" aria-haspopup="menu" aria-expanded={expanded}
            onClick={event => setOpen(expanded ? null : { group, anchor: event.currentTarget })}>
            {label}<ChevronLeft size={14} strokeWidth={2.3} aria-hidden="true" />
          </button>
        </h2>
        <ResultRows>{rows}</ResultRows>
      </section>;
    })}
    {open && groups.includes(open.group) && <GroupMenu
      anchor={open.anchor} group={open.group} groups={groups} params={params} data={data} allMatches={allMatches}
      close={close}
      jump={start => {
        close();
        const page = Math.floor(start / data.pageSize) + 1;
        if (page === data.page) scrollToContractGroup(start);
        else onPageChange(page, start);
      }}
    />}
  </div>;
}

function GroupMenu({ anchor, group, groups, data, params, allMatches, close, jump }: {
  anchor: HTMLButtonElement;
  group: Group;
  groups: Group[];
  data: ContractListResult;
  params: Props["params"];
  allMatches?: Contract[];
  close: () => void;
  jump: (start: number) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const letters = params.sort === "name_asc" || params.sort === "name_desc";
  // Only look beyond the visible page when it cannot supply the closest groups.
  const index = groups.indexOf(group);
  const radius = 2;
  const acrossPages = (data.page > 1 && index <= radius) ||
    (data.page * data.pageSize < data.total && index + radius >= groups.length);
  const request = { ...params, page: 1, pageSize: data.total };
  const { data: otherGroups, isFetching } = useQuery({
    queryKey: ["contracts", "groups", request],
    enabled: acrossPages && !allMatches,
    networkMode: "always",
    staleTime: 30_000,
    retry: false,
    queryFn: async () => {
      const result = await fetchContractsList(request);
      return result.items.length === data.total ? groupStarts(result.items, params).groups : null;
    }
  });
  const available = useMemo(() => !acrossPages ? groups : allMatches
    ? groupStarts(allMatches, params).groups : otherGroups ?? groups,
  [acrossPages, groups, allMatches, params, otherGroups]);
  // The first visible group may have begun several pages earlier.
  const nextGroup = available.findIndex(item => item.start > group.start);
  const current = (nextGroup < 0 ? available.length : nextGroup) - 1;
  const nearby = available.slice(Math.max(0, current - radius), current + radius + 1);

  useLayoutEffect(() => {
    menu.current?.querySelector<HTMLButtonElement>("[aria-current]")?.focus({ preventScroll: true });
  }, [available[current]?.start]);

  useLayoutEffect(() => {
    const dismiss = (event: Event) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !anchor.contains(target)) close();
    };
    const main = anchor.closest(".main");
    const initialTop = main?.scrollTop;
    const onScroll = () => { if (main?.scrollTop !== initialTop) close(); };
    main?.addEventListener("scroll", onScroll);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      main?.removeEventListener("scroll", onScroll);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [anchor, close]);

  return <FloatingOverlay anchor={anchor} className="contract-group-overlay no-print">
    <div ref={menu} role="menu" aria-label={group.label} aria-busy={isFetching}
      aria-orientation={letters ? "horizontal" : "vertical"}
      onKeyDown={event => {
        if (event.key === "Escape" || event.key === "Tab") {
          if (event.key === "Escape") event.preventDefault();
          anchor.focus({ preventScroll: true });
          close();
          return;
        }
        const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
            : (i + (event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1) + buttons.length) % buttons.length;
          buttons[next].focus();
        }
      }}>
      {nearby.map(item => {
        const active = item === available[current];
        const Icon = active ? Check : item.start < group.start ? ArrowUp : ArrowDown;
        return <button key={item.start} type="button" role="menuitem"
          aria-current={active ? "location" : undefined} onClick={() => jump(item.start)}>
          {item.label}{!letters && <Icon size={14} aria-hidden="true" />}
        </button>;
      })}
    </div>
  </FloatingOverlay>;
}
