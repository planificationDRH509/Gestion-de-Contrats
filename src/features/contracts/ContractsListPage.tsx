import { normalizePrintStatus } from "../../data/contractPrintStatus";
import { useSupabaseRestriction } from "../../data/supabase/serviceRestriction";
import { contractViewKey, type ContractCursor, type ReturnRow } from "./ContractPager";
import { ContractExtraFilters, LotOptions, PositionOptions, allDossiers, extraFilterChips, multiFilter, type DossierFilter, type LotFilter } from "./ContractExtraFilters";
import { ContractDateFields } from "./ContractDateFields";
import { contractPositionFilters } from "./contractPositionFilters";
import { contractExtraMatcher, emptyExtraFilters, invertContractMatches, salaryBounds, type ExtraFilters } from "./contractFilterCriteria";
import { useContractSelection } from "./useContractSelection";
import { useCloseOnContractScroll } from "./useCloseOnContractScroll";
import { usePausePrintedSelection } from "./ContractSelectionSession";
import { useContractCardEdit } from "./ContractCardEdit";
import { useCardSpelling } from "../spelling/localSpelling";
import { NavigationScope, useSessionState } from "../../lib/navigationState";
import { AnimatedCount, useSearchSnapshot } from "../../app/ui/resultMotion";
import { ContractGroupRows, scrollToContractGroup, useContractGroupOffset } from "./ContractGroupRows";
import { FilterIcon } from "../../app/ui/AnimatedIcons";
import {
  ArrowDownWideNarrow, ArrowLeftRight, Camera, X, BriefcaseBusiness, CalendarDays, Check, Clock3, EllipsisVertical,
  Folder, FolderPlus, Landmark, Layers, ListFilter, ListPlus, Map as MapIcon, MapPin,
  MessageSquare, Pencil, Pin, Printer, Search, StickyNote, Undo2, Users
} from "lucide-react";
import { ContractCardSummary, getContractStatusLabel, STATUS_MENU_OPTIONS, useContractStepInFooter } from "./ContractCardSummary";
import { MobileContract } from "./MobileContract";
import { useRestrictions } from "../restrictions/RestrictionRegistry";
import { useFiscalYearFilter } from "../../lib/useFiscalYearFilter";
import { useMinisters } from "../settings/ministersApi";
import { numberToFrenchWords } from "../../lib/numberToFrenchWords";
import { useSalaryGrid } from "../salary-grid/salaryGridApi";
import { genderedTitle, gridPositions } from "../salary-grid/salaryGrid";
import { createContext, memo, useContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useLocation, useNavigationType } from "react-router-dom";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/auth";
import {
  fetchContractsList,
  useContractsByIds,
  useContractsList,
  useDeleteContracts,
  usePrintJob,
  useChangeContractsStatus,
  useChangeContractsDuration,
  useUpdateContractComment,
  useAppendContractComments
} from "./contractsApi";
import { useAppUsers } from "../auth/usersApi";
import { type AppUser, type Dossier, type PersonalTask, Contract, ContractDateFilterMode, ContractSort, ContractStatus, Tag } from "../../data/types";
import { POST_IT_MAX_LENGTH } from "../../data/repositories/TagRepository";
import { Pagination, PaginationShortcut, ScrollToEdge } from "../../app/components/Pagination";
import { formatCurrency } from "../../lib/format";
import { getDataProvider } from "../../data/dataProvider";
import { DossierRoadmap, RoadmapButton } from "../dossiers/DossierRoadmap";
import type { RoadmapPage } from "../dossiers/roadmapPages";
import { useDossiersList, useRoadmapPages } from "../dossiers/dossiersApi";
import { DossierPicker } from "../dossiers/DossierPicker";
import { useChangeContractTagAssignments, useCreateTag, useTags } from "./tagsApi";
import { useAddresses, useInstitutions } from "../settings/suggestionsApi";
import { CENTRAL_OFFICE } from "../../lib/institutions";
import {
  getFiscalYearForDate,
  getTodayDateInputValue,
  isPastFiscalYear
} from "../../lib/contractDateFilters";
import { useFiscalYear } from "../settings/settingsApi";
import { dossierTrail, getDossierColor, paletteColorForId } from "../../lib/dossier";
import { createExcelClipboardText, createExcelWorkbookBlob, type ExcelCellValue } from "../../lib/excelExport";
import { PersonAttachmentsDialog } from "../attachments/PersonAttachmentsDialog";
import { PersonAttachmentsButton } from "../attachments/PersonAttachmentsButton";
import { alertsMenuLabel, SavedContractAlertsDialog } from "./ContractAlertsDialog";
import { contractAlertCount } from "../../lib/contractDocumentAlerts";
import { ContractCommentModal } from "./ContractCommentModal";
import { ContractPhoneDialog } from "./ContractPhoneDialog";
import { ContractCardDetails } from "./ContractCardDetails";
import { ContractsImportModal } from "./ContractsImportModal";
import { TagBadge } from "./TagBadge";
import { formatInstitutionAssignment } from "../institutions/institutionPrepositions";
import { useInstitutionPrepositions } from "../institutions/institutionPrepositionsApi";
import {
  applySuggestionPrefix,
  normalizeSuggestionGrammarValue
} from "../../lib/suggestionPrefixes";
import { usePrivateTasks } from "../tasks/tasksApi";
import {
  indexTasksByContractNif,
  normalizeContractNif
} from "../tasks/taskMentions";
import { ContractSyncIndicator } from "./ContractSyncIndicator";
import { usePinnedContracts } from "./pinnedContracts";
import { getPendingOutbox } from "../../data/local/offlineStore";
import { syncSupabaseOutbox } from "../../data/supabase/supabaseProvider";
import { ContractTaskIndicator } from "./ContractTaskIndicator";
import {
  combineAssignmentAndInstitutionLocationFilters,
  getLinkedInstitutionFilters,
  updateInstitutionFilterSelection,
  type InstitutionFilterSelection
} from "./institutionLocationFilters";
import { sortContracts } from "../../lib/contractSorting";
import { printContractList } from "./printContractList";

import { useContractLists } from "../lists/listsApi";
import { type ContractList, listError, listName } from "../lists/listModel";
import { ContractActionsMenu } from "./ContractActionsMenu";
import { ListAssignmentDialog } from "../lists/ListAssignmentDialog";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";
import { ContractsScopeButton } from "./ContractsScopeButton";
import { useWiderContractSearch } from "./useWiderContractSearch";

type ContractMenuView = "main" | "status" | "export" | "tags";
type ContractMenu = { id: string; scope?: "selection" } & (
  { trigger: HTMLButtonElement; cardMenu?: "mouse" | "accessible" } | { trigger?: undefined; x: number; y: number }
);
const emptyUsers: AppUser[] = [];
const emptyDossiers: Dossier[] = [];
const emptyTasks: PersonalTask[] = [];
const formatContractTotal = new Intl.NumberFormat("fr-FR").format;
const CONTRACT_PAGE_SIZE_OPTIONS = [25, 50, 100, 150, 250, 500] as const;
const DURATION_FILTER_OPTIONS = Array.from({ length: 12 }, (_, index) => `${index + 1} mois`);

function readContractsPageSize() {
  const value = Number(localStorage.getItem("contracts_page_size"));
  return CONTRACT_PAGE_SIZE_OPTIONS.includes(value as any) ? value : 25;
}

const DATE_FILTER_OPTIONS = [
  { id: "all", label: "Toutes les dates" },
  { id: "day", label: "Aujourd'hui" },
  { id: "week", label: "Semaine actuelle" },
  { id: "month", label: "Mois actuel" }
] as const;

const STATUS_FILTER_OPTIONS: { id: ContractStatus; label: string }[] = [
  { id: "liste", label: "En lot" },
  ...STATUS_MENU_OPTIONS
];

type LotView = { id: string; ids?: string[]; fiscalYear: string };

export function ContractsListPage() {
  const scope = useContext(NavigationScope);
  const { state } = useLocation();
  const dossier = state?.dossierView as string | undefined;
  const lot = state?.lotView as LotView | undefined;
  const viewKey = contractViewKey(dossier, lot?.id);
  return <NavigationScope.Provider value={scope && scope + viewKey} key={viewKey}>
    <ContractResults dossier={dossier} lot={lot} owner={scope} />
  </NavigationScope.Provider>;
}

function ContractResults({ dossier, lot, owner }: { dossier?: string; lot?: LotView; owner: string }) {
  const [returnRow, setReturnRow] = useSessionState<ReturnRow | null>("contracts.return", null);
  const { user, can } = useAuth();
  const { entries: salaryGrid, data: salaryGridData } = useSalaryGrid();
  const navigate = useNavigate();
  const isMobile = useIsMobileViewport();
  const stepInFooter = useContractStepInFooter();
  const listsQuery = useContractLists();
  const listsByContract = useMemo(() => new Map((listsQuery.data ?? []).flatMap(list => list.members.map(member => [member.id, list] as const))), [listsQuery.data]);
  const [listAssignmentIds, setListAssignmentIds] = useState<string[] | null>(null);
  const lotUnavailable = listsQuery.isPending || listsQuery.isError;
  const pendingBadgeClick = useRef<number>();
  useEffect(() => () => window.clearTimeout(pendingBadgeClick.current), []);

  function assignLot(id: string) {
    setListAssignmentIds([id]);
  }
  const restrictions = useRestrictions();
  const workspaceId = user?.workspaceId ?? "";
  const spelling = useCardSpelling(workspaceId);
  const userId = user?.id ?? "";
  const pinnedContracts = usePinnedContracts();
  const { fiscalYear } = useFiscalYear();
  const { registry: ministerRegistry } = useMinisters();
  const fiscalYearIsPast = isPastFiscalYear(fiscalYear);
  const currentFiscalYear = getFiscalYearForDate(new Date());

  const [showAll, setShowAll] = useSessionState("ContractsListPage.showAll", () => Boolean(dossier || lot) || localStorage.getItem("contracts_view_all") === "true");
  const [storedStatus, setStatusFilter] = useSessionState<ContractStatus[] | ContractStatus | "all">("ContractsListPage.statusFilter", []);
  const statusFilter = useMemo(() => {
    // Earlier sessions stored a single step or "all".
    const values = Array.isArray(storedStatus) ? storedStatus : storedStatus === "all" ? [] : [storedStatus];
    return [...new Set(values.map(normalizePrintStatus))];
  }, [storedStatus]);
  function toggleStatusFilter(status: ContractStatus | "all") {
    setStatusFilter(status === "all" ? [] : statusFilter.includes(status)
      ? statusFilter.filter(value => value !== status) : [...statusFilter, status]);
    setPage(1);
  }
  const [storedDossier, setDossierFilter] = useSessionState<DossierFilter | string | null>("ContractsListPage.dossierFilterId", dossier ?? null);
  // Existing sessions and links from the Dossiers page contain a single ID.
  const folder = useMemo<DossierFilter>(() => typeof storedDossier === "string"
    ? { mode: "with", ids: [storedDossier] } : storedDossier ?? allDossiers, [storedDossier]);
  function changeDossierFilter(next: DossierFilter) {
    setDossierFilter(next);
    showFirstFilteredPage();
  }
  const [lotFilter, setLotFilter] = useSessionState<LotFilter>("ContractsListPage.selectedLotIds", lot ? lot.ids ?? [lot.id] : []);
  const selectedLotIds = Array.isArray(lotFilter) ? lotFilter : undefined;
  const lotPresence = Array.isArray(lotFilter) ? undefined : lotFilter;
  const needsLots = Boolean(lotPresence || selectedLotIds?.length);
  const homeYear = useFiscalYearFilter(workspaceId, userId);
  const viewYear = useSessionState("ContractsListPage.folderYear", lot?.fiscalYear ?? currentFiscalYear);
  const [fiscalYearFilter, setFiscalYearFilter] = dossier || lot ? viewYear : homeYear;
  const [dateFilterMode, setDateFilterMode] = useSessionState<ContractDateFilterMode>("ContractsListPage.dateFilterMode", "all");
  const [dateFilterDate, setDateFilterDate] = useSessionState("ContractsListPage.dateFilterDate", () => getTodayDateInputValue());
  const [dateFilterStart, setDateFilterStart] = useSessionState("ContractsListPage.dateFilterStart", () => getTodayDateInputValue());
  const [dateFilterEnd, setDateFilterEnd] = useSessionState("ContractsListPage.dateFilterEnd", () => getTodayDateInputValue());
  const [storedTagIds, setTagFilterIds] = useSessionState<string[] | string | null>("ContractsListPage.tagFilterId", null);
  // Older sessions store a single Post-it ID.
  const tagFilterIds = useMemo(() => typeof storedTagIds === "string" ? [storedTagIds] : storedTagIds ?? [], [storedTagIds]);
  const [selectedAssignments, setSelectedAssignments] = useSessionState<string[]>("ContractsListPage.selectedAssignments", []);
  const [storedPositions, setSelectedPositions] = useSessionState<string[]>("ContractsListPage.selectedPositions", []);
  const [personnelTypes, setPersonnelTypes] = useSessionState<string[]>("ContractsListPage.personnelTypes", []);
  const [selectedDurations, setSelectedDurations] = useSessionState<string[]>("ContractsListPage.selectedDurations", []);
  const [selectedUserIds, setSelectedUserIds] = useSessionState<string[]>("ContractsListPage.selectedUserIds", []);
  const [selectedDepartments, setSelectedDepartments] = useSessionState<string[]>("ContractsListPage.selectedDepartments", []);
  const [selectedCommunes, setSelectedCommunes] = useSessionState<string[]>("ContractsListPage.selectedCommunes", []);
  const [extra, setExtra] = useSessionState("ContractsListPage.extraFilters", emptyExtraFilters);
  const [invertFilters, setInvertFilters] = useSessionState("ContractsListPage.invertFilters", false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useSessionState("ContractsListPage.showAdvancedFilters", false);
  const [query, setQuery] = useSessionState("ContractsListPage.query", "");
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  useEffect(() => {
    if (!query.trim()) { setDebouncedQuery(""); return; }
    const timer = window.setTimeout(() => setDebouncedQuery(query), 140);
    return () => window.clearTimeout(timer);
  }, [query]);
  const search = query.trim() ? debouncedQuery : "";
  const [sort, setSort] = useSessionState<ContractSort>("ContractsListPage.sort", "createdAt_desc");
  const [page, setPage] = useSessionState("ContractsListPage.page", 1);
  const [pageSize, setPageSize] = useSessionState("ContractsListPage.pageSize", readContractsPageSize);
  const pageRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const expandToolbar = () => {
    const header = headerRef.current;
    if (header?.dataset.size === "compact") header.dataset.size = "full";
  };
  useEffect(() => {
    const header = headerRef.current;
    const main = header?.closest(".main");
    if (isMobile || !header || !main) return;

    let lastTop = main.scrollTop;
    const onScroll = () => {
      const top = Math.max(0, main.scrollTop);
      // Ignore small trackpad reversals without re-rendering the list.
      if (top > 32 && Math.abs(top - lastTop) < 6) return;
      if (top <= 32 || top < lastTop) expandToolbar();
      else if (header.dataset.size !== "compact" && !header.matches(':focus-within, :has([aria-haspopup][aria-expanded="true"])')) {
        header.dataset.size = "compact";
      }
      lastTop = top;
    };
    main.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      main.removeEventListener("scroll", onScroll);
      delete header.dataset.size;
    };
  }, [isMobile]);
  const [selectingResults, setSelectingResults] = useState(false);
  const resultSelectionRequest = useRef<AbortController | null>(null);
  const selectPageCheckbox = useRef<HTMLInputElement>(null);
  const listPrintRequest = useRef<AbortController | null>(null);

  const [exportWithPrepositions, setExportWithPrepositions] = useState(true);
  const [contextMenu, setContextMenu] = useState<ContractMenu | null>(null);
  useCloseOnContractScroll(pageRef, contextMenu !== null, () => setContextMenu(null));
  const [bulkDuration, setBulkDuration] = useState<number | "">("");
  const [bulkComment, setBulkComment] = useState("");
  const appendComments = useAppendContractComments();
  const [dossierPickerIds, setDossierPickerIds] = useState<string[] | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [menuView, setMenuView] = useState<ContractMenuView>("main");
  const [tagSearch, setTagSearch] = useState("");
  const [expandedIds, setExpandedIds] = useSessionState<string[]>("ContractsListPage.expandedIds", []);
  const [alertsContract, setAlertsContract] = useState<Contract | null>(null);
  const [phoneContract, setPhoneContract] = useState<Contract | null>(null);
  const [commentOpen, setCommentOpen] = useSessionState<string | null>("ContractsListPage.commentOpen", null);
  const [importOpen, setImportOpen] = useState(false);
  const cardMenu = contextMenu?.trigger && contextMenu.cardMenu;
  const isCardPopup = Boolean(cardMenu || (contextMenu && !contextMenu.trigger));
  const isActionList = isCardPopup && menuView === "main";
  const menuButtonSelector = isActionList ? '[role="menuitem"]:not(:disabled)' : "button:not(:disabled)";
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const tagFilterRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function openTagFilter(event: KeyboardEvent) {
      // Use the character produced by the keyboard layout, including AltGr and Option.
      if (event.key !== "#" || event.defaultPrevented || event.repeat || event.isComposing ||
          event.metaKey || (event.ctrlKey && !event.altKey && !event.getModifierState("AltGraph"))) return;
      const trigger = tagFilterRef.current;
      if (!trigger || document.querySelector('dialog[open], [aria-modal="true"]')) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable ||
          target.closest('input:not([type="checkbox"], [type="radio"]), textarea, select, [role="textbox"]'))) return;

      event.preventDefault();
      trigger.focus();
      trigger.click();
    }
    window.addEventListener("keydown", openTagFilter);
    return () => window.removeEventListener("keydown", openTagFilter);
  }, []);

  // A new click in Dossiers or Lots starts a filtered list. Back and reload restore the visit.
  const navigationType = useNavigationType();
  const { state, key } = useLocation();
  useLayoutEffect(() => {
    if (navigationType !== "POP" && state?.fromContractsSidebar) setReturnRow(null);
  }, [key, navigationType, state, setReturnRow]);
  useLayoutEffect(() => {
    if ((!dossier && !lot) || navigationType !== "PUSH") return;
    clearFilters();
    if (dossier) setDossierFilter(dossier);
    if (lot) {
      setLotFilter(lot.ids ?? [lot.id]);
      setFiscalYearFilter(lot.fiscalYear);
    }
    setShowAll(true);
    setShowAdvancedFilters(false);
    setSelectionView(null);
    setReturnRow(null);
  }, [dossier, lot, navigationType]);

  useLayoutEffect(() => {
    const menu = contextMenuRef.current;
    if (!contextMenu || !menu) return;
    const position = () => {
      const margin = 8;
      const maxX = window.innerWidth - menu.offsetWidth - margin;
      if (contextMenu.trigger) {
        const rect = contextMenu.trigger.getBoundingClientRect();
        const below = window.innerHeight - rect.bottom - 2 * margin;
        const above = rect.top - 2 * margin;
        const opensAbove = menu.scrollHeight + (menu.offsetHeight - menu.clientHeight) > below && above > below;
        menu.style.maxHeight = `${Math.max(0, opensAbove ? above : below)}px`;
        menu.style.top = `${opensAbove ? rect.top - margin - menu.offsetHeight : rect.bottom + margin}px`;
        const left = cardMenu ? rect.right - menu.offsetWidth : rect.left - 160;
        menu.style.left = `${Math.max(margin, Math.min(left, maxX))}px`;
        if (cardMenu) menu.style.transformOrigin = opensAbove ? "right bottom" : "right top";
      } else {
        menu.style.maxHeight = "calc(100dvh - 16px)";
        const top = Math.max(margin, Math.min(contextMenu.y, window.innerHeight - menu.offsetHeight - margin));
        const left = Math.max(margin, Math.min(contextMenu.x, maxX));
        menu.style.top = `${top}px`;
        menu.style.left = `${left}px`;
        menu.style.transformOrigin = `${contextMenu.x - left}px ${contextMenu.y - top}px`;
      }
    };
    position();
    const first = menu.querySelector<HTMLElement>(menuView === "tags" ? "input" : menuButtonSelector);
    if (!menu.contains(document.activeElement)) first?.focus({ preventScroll: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(position);
    observer?.observe(menu);
    if (contextMenu.trigger) observer?.observe(contextMenu.trigger);
    document.addEventListener("scroll", position, true);
    return () => {
      observer?.disconnect();
      document.removeEventListener("scroll", position, true);
    };
  }, [contextMenu, cardMenu, menuButtonSelector, menuView, tagFilterIds.length]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!contextMenu.trigger?.contains(target) && !contextMenuRef.current?.contains(target)) close();
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", close);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!actionMessage) return;
    const timeout = window.setTimeout(() => setActionMessage(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [actionMessage]);

  const selectContractsScope = (nextShowAll: boolean, userIds: string[] = []) => {
    setSelectionView(null);
    setShowAll(nextShowAll);
    setSelectedUserIds(userIds);
    if (!dossier && !lot) localStorage.setItem("contracts_view_all", String(nextShowAll));
    if (showAll !== nextShowAll || selectedUserIds.length || userIds.length) setPage(1);
  };

  function handlePageSizeChange(nextPageSize: number) {
    pageRef.current?.closest(".main")?.scrollTo({ top: 0 });
    if (selectionView) {
      setSelectionView({ ...selectionView, page: 1, pageSize: nextPageSize });
      return;
    }
    setPageSize(nextPageSize);
    setPage(1);
    localStorage.setItem("contracts_page_size", String(nextPageSize));
  }

  const positionsData = useMemo(() => gridPositions(salaryGrid), [salaryGrid]);
  const institutionsQuery = useInstitutions(workspaceId);
  const { data: institutionsData = [], isLoading: loadingInstitutions } = institutionsQuery;
  const { rules: institutionPrepositions } = useInstitutionPrepositions();
  const { data: addressesData = [] } = useAddresses(workspaceId);

  const positionFilters = useMemo(() => contractPositionFilters(salaryGrid), [salaryGrid]);
  const selectedPositions = useMemo(() => positionFilters.groupSelection(storedPositions), [positionFilters, storedPositions]);
  const matchesPosition = useMemo(() => positionFilters.matcher(selectedPositions, personnelTypes),
    [positionFilters, selectedPositions, personnelTypes]);
  const locationSelection = useMemo<InstitutionFilterSelection>(() => ({
    institution: selectedAssignments,
    department: selectedDepartments,
    commune: selectedCommunes
  }), [selectedAssignments, selectedDepartments, selectedCommunes]);
  const linkedLocationFilters = useMemo(
    () => getLinkedInstitutionFilters(institutionsData, locationSelection),
    [institutionsData, locationSelection]
  );
  function changeLocationFilter(key: keyof InstitutionFilterSelection, values: string[]) {
    if (!values.length) {
      const clear = { institution: setSelectedAssignments, department: setSelectedDepartments, commune: setSelectedCommunes };
      clear[key]([]);
      setPage(1);
      return;
    }
    const next = updateInstitutionFilterSelection(institutionsData, locationSelection, key, values);
    setSelectedAssignments(next.institution);
    setSelectedDepartments(next.department);
    setSelectedCommunes(next.commune);
    setPage(1);
  }
  const effectiveAssignments = useMemo(
    () => combineAssignmentAndInstitutionLocationFilters(
      institutionsData,
      selectedAssignments,
      selectedDepartments,
      selectedCommunes
    ),
    [institutionsData, selectedAssignments, selectedCommunes, selectedDepartments]
  );

  const lotSummary = useMemo(() => {
    if (lotFilter === "with") return "Avec lot";
    if (lotFilter === "without") return "Sans lot";
    if (!lotFilter.length) return "";
    if (lotFilter.length > 1) return `${lotFilter.length} lots`;
    const choice = listsQuery.data?.find(list => list.id === lotFilter[0]);
    return choice ? `${listName(choice)} · ${choice.visaNumber || choice.id.slice(0, 8)}` : lotFilter[0];
  }, [listsQuery.data, lotFilter]);
  const lotContractIds = useMemo(() => {
    if (!selectedLotIds?.length) return undefined;
    const selectedLots = new Set(selectedLotIds);
    const ids = (listsQuery.data ?? []).filter(lot => selectedLots.has(lot.id))
      .flatMap(lot => lot.members.map(member => member.id));
    return [...new Set(ids)];
  }, [listsQuery.data, selectedLotIds]);

  const queryParams = useMemo(() => ({
    workspaceId,
    query: search || undefined,
    sort,
    page,
    pageSize,
    pinnedIds: pinnedContracts.ids,
    onlyMine: !showAll,
    userId,
    createdByIds: selectedUserIds.length > 0 ? selectedUserIds : undefined,
    status: statusFilter.length > 1 ? statusFilter : statusFilter[0],
    dossierId: folder.mode === "without" ? null : folder.ids.length === 1 ? folder.ids[0] : undefined,
    dossierIds: folder.mode !== "with" || folder.ids.length === 1 ? undefined
      : folder.ids.length ? folder.ids : "any" as const,
    includeIds: lotContractIds,
    fiscalYear: fiscalYearFilter,
    dateFilterMode: dateFilterMode !== "all" ? dateFilterMode : undefined,
    dateFilterDate: dateFilterMode === "day" ? dateFilterDate : undefined,
    dateFilterStart: dateFilterMode === "range" ? dateFilterStart : undefined,
    dateFilterEnd: dateFilterMode === "range" ? dateFilterEnd : undefined,
    tagId: tagFilterIds.length === 1 ? tagFilterIds[0] : undefined,
    tagIds: tagFilterIds.length > 1 ? tagFilterIds : undefined,
    assignments: effectiveAssignments,
    durations: selectedDurations.length > 0 ? selectedDurations.map(value => Number.parseInt(value, 10)) : undefined
  }), [
    fiscalYearFilter,
    dateFilterDate,
    dateFilterEnd,
    dateFilterMode,
    dateFilterStart,
    folder,
    lotContractIds,
    effectiveAssignments,
    page,
    pageSize,
    pinnedContracts.ids,
    search,
    selectedDurations,
    selectedUserIds,
    showAll,
    sort,
    statusFilter,
    tagFilterIds,
    userId,
    workspaceId
  ]);

  const { data: dossiers = emptyDossiers } = useDossiersList(workspaceId);
  const { data: tags = [] } = useTags(workspaceId);
  const { data: appUsers = emptyUsers } = useAppUsers();

  const userFilterOptions = useMemo(() => {
    const names = appUsers.map(u => u.fullName.trim() || u.username);
    return appUsers.map((u, index) => ({
      id: u.id,
      label: names.filter(name => name === names[index]).length > 1
        ? `${names[index]} (@${u.username})` : names[index]
    })).sort((a, b) => a.label.localeCompare(b.label, "fr"));
  }, [appUsers]);
  const userFilterLabel = useCallback((id: string) =>
    userFilterOptions.find(option => option.id === id)?.label ?? "Utilisateur inconnu",
  [userFilterOptions]);

  function changeExtra(patch: Partial<ExtraFilters>) {
    setExtra(previous => ({ ...previous, ...patch }));
    setPage(1);
  }

  const extraChips = extraFilterChips(extra);
  const hasExtra = extraChips.length > 0;
  const listFilterCount = [selectedAssignments, selectedDepartments, selectedCommunes, statusFilter,
    selectedDurations].filter(values => values.length).length + Number(Boolean(selectedLotIds?.length))
    + Number(dateFilterMode !== "all") + Number(Boolean(folder.mode));
  const hasListFilters = Boolean(listFilterCount || selectedUserIds.length || tagFilterIds.length || query.trim());
  const canInvert = hasListFilters || hasExtra || Boolean(lotPresence || matchesPosition);
  const inverted = canInvert && invertFilters;
  useEffect(() => {
    if (!canInvert && invertFilters) setInvertFilters(false);
  }, [canInvert, invertFilters, setInvertFilters]);

  const needsAll = hasExtra || inverted || Boolean(lotPresence || matchesPosition);
  const extraKey = needsAll ? JSON.stringify({
    extra: hasExtra ? extra : undefined, inverted, lotPresence, selectedPositions, personnelTypes
  }) : undefined;
  const loadingLots = needsLots && listsQuery.isPending;
  const missingReference = extra.restrictions && !restrictions.downloaded ? "Liste de restriction indisponible."
    : (matchesPosition || extra.salaryMode === "outside" || extra.anomaly === "salary") && !salaryGridData ? "Grille salariale indisponible."
    : needsLots && !loadingLots && !listsQuery.data ? "Lots indisponibles."
    : inverted && (selectedDepartments.length || selectedCommunes.length) && !institutionsQuery.data
      ? "Institutions indisponibles." : undefined;

  // Use the same positive query as normal, including lots, linked locations and search.
  const listParams = needsAll ? { ...queryParams, page: 1, all: true } : queryParams;
  const result = useContractsList(listParams);
  // With only extra criteria the positive query already contains the whole year.
  const yearParams = {
    workspaceId, userId, onlyMine: !showAll, fiscalYear: fiscalYearFilter, sort,
    pinnedIds: pinnedContracts.ids, page: 1, pageSize, all: true
  };
  const yearQueries = inverted && hasListFilters ? [{
    queryKey: ["contracts", yearParams],
    queryFn: () => fetchContractsList(yearParams),
    networkMode: "always" as const
  }] : [];
  const [yearResult] = useQueries({ queries: yearQueries });
  const isLoading = loadingLots || result.isLoading || Boolean(yearResult?.isLoading);
  const isFetching = loadingLots || result.isFetching || Boolean(yearResult?.isFetching);
  const isError = result.isError || Boolean(yearResult?.isError);
  const baseData = loadingLots || result.isPlaceholderData || missingReference || (yearResult && !yearResult.data)
    ? undefined : result.data;
  const yearData = yearResult?.data;
  const scopedItems = useMemo(() => {
    if (!needsAll || !baseData) return;
    const { invalidMin, invalidMax } = salaryBounds(extra);
    if (invalidMin || invalidMax) return [];
    const items = lotPresence || matchesPosition
      ? baseData.items.filter(contract => (!lotPresence || listsByContract.has(contract.id) === (lotPresence === "with"))
        && (!matchesPosition || matchesPosition(contract)))
      : baseData.items;
    const matches = hasExtra ? items.filter(contractExtraMatcher(extra, {
      restrictions: restrictions.byNif, grid: salaryGridData, spelling
    })) : items;
    return inverted ? invertContractMatches((yearData ?? baseData).items, matches) : matches;
  }, [baseData, needsAll, lotPresence, listsByContract, matchesPosition, hasExtra, extra, restrictions.byNif, salaryGridData, spelling, inverted, yearData]);
  const filteredData = useMemo(() => scopedItems ? {
    items: scopedItems.slice((page - 1) * pageSize, page * pageSize), total: scopedItems.length, page, pageSize
  } : baseData, [baseData, scopedItems, page, pageSize]);
  const wider = useWiderContractSearch(queryParams, filteredData, query, scopedItems, extraKey);
  // Follow the controls themselves, even when an edit leaves the effective query unchanged.
  const filterKey = JSON.stringify({
    view: contractViewKey(dossier, lot?.id), query, sort, showAll, selectedUserIds, statusFilter, folder, lotFilter,
    fiscalYearFilter, dateFilterMode, dateFilterDate, dateFilterStart, dateFilterEnd, tagFilterIds,
    selectedAssignments, selectedDepartments, selectedCommunes, selectedDurations, storedPositions,
    personnelTypes, extra, invertFilters, expanded: wider.expanded
  });
  const filtersLoading = (needsLots && !listsQuery.data) ||
    ((selectedCommunes.length || selectedDepartments.length) && loadingInstitutions);
  const {
    selected, setSelected, verifyingSelection, view, setSelectionView,
    paused, resumeSelection, keepFailed, forgetDeleted
  } = useContractSelection(workspaceId, pageSize,
    Boolean(result.data && !result.isPlaceholderData && !isFetching),
    Math.max(result.dataUpdatedAt ?? 0, yearResult?.dataUpdatedAt ?? 0));
  const pausePrintedSelection = usePausePrintedSelection();
  const selectionView = isMobile ? null : view;
  const hasSelection = selected.length > 0;
  const roadmaps = useRoadmapPages(true, true);
  const pagesByContract = useMemo(() => {
    const groups = new Map<string, RoadmapPage[]>();
    for (const page of roadmaps.pages ?? []) {
      if (!("contract_ids" in page)) continue;
      for (const id of page.contract_ids) {
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id)!.push(page);
      }
    }
    return groups;
  }, [roadmaps.pages]);
  const [roadmap, setRoadmap] = useState<{ ids: string[]; name: string; single?: boolean } | null>(null);
  const [phoneSelection, setPhoneSelection] = useState<string[]>([]);
  const selectingPages = isMobile && can("contracts.edit") && phoneSelection.length > 0;
  useContractGroupOffset(pageRef, isMobile, selectingPages);
  function openSharedRoadmap(ids: string[]) {
    setContextMenu(null);
    setRoadmap({ ids, name: ids.length + (ids.length === 1 ? " contrat" : " contrats") });
  }
  const isBulkTagContext = contextMenu?.scope === "selection";
  const selectionTagsOpen = isBulkTagContext && menuView === "tags";
  const showingSelection = Boolean(selectionView);
  const collapseFilters = useCallback(() => setShowAdvancedFilters(false), [setShowAdvancedFilters]);
  useCloseOnContractScroll(pageRef, showAdvancedFilters && !showingSelection, collapseFilters, filterKey);
  const selectedContractsQuery = useContractsByIds(
    showingSelection || selectionTagsOpen ? selected : [], workspaceId, showingSelection
  );
  const selectedContracts = selectedContractsQuery.data ?? [];
  const checkedRows = useMemo(() => showingSelection && selectedContractsQuery.data
    ? sortContracts(selectedContractsQuery.data, sort) : undefined,
  [showingSelection, selectedContractsQuery.data, sort]);
  const allMatches = selectionView ? checkedRows : wider.allItems ?? scopedItems;

  function toggleSelectionView() {
    setContextMenu(null);
    if (selectionView) {
      setSelectionView(null);
    } else if (hasSelection) {
      const scrollTop = pageRef.current?.closest(".main")?.scrollTop ?? 0;
      setSelectionView({ page: 1, pageSize, scrollTop });
    }
  }

  const previousView = useRef(selectionView);
  useLayoutEffect(() => {
    const previous = previousView.current;
    previousView.current = selectionView;
    if (selectionView && !hasSelection && !verifyingSelection) {
      setSelectionView(null);
      return;
    }
    if (Boolean(previous) === Boolean(selectionView)) return;
    const main = pageRef.current?.closest(".main");
    if (main) main.scrollTop = previous?.scrollTop ?? 0;
  }, [selectionView, hasSelection, verifyingSelection, setSelectionView]);

  useEffect(() => () => listPrintRequest.current?.abort(), [selected, workspaceId]);
  useLayoutEffect(() => {
    setSelectingResults(false);
    return () => { resultSelectionRequest.current?.abort(); };
  }, [filterKey, selected, showingSelection]);
  const previousFilters = useRef(filterKey);
  useLayoutEffect(() => {
    if (previousFilters.current !== filterKey) {
      previousFilters.current = filterKey;
      const main = pageRef.current?.closest(".main");
      if (main) main.scrollTop = 0;
    }
    setContextMenu(menu => menu?.id === "tag-filter-trigger" ? menu : null);
  }, [filterKey]);
  useLayoutEffect(() => { setContextMenu(null); }, [isMobile]);
  useLayoutEffect(() => {
    if (hasSelection) return;
    setContextMenu(menu => menu?.scope === "selection" ? null : menu);
    setBulkComment("");
    setBulkDuration("");
  }, [hasSelection]);
  const { data: listData, pending: listPending } = useSearchSnapshot(
    { data: wider.data, isFetching, isPlaceholderData: result.isPlaceholderData, isError },
    JSON.stringify({ ...queryParams, extraKey }),
    JSON.stringify([workspaceId, userId, inverted, inverted ? fiscalYearFilter : undefined]), query.trim() !== search.trim()
  );
  const pending = selectionView ? verifyingSelection || selectedContractsQuery.isLoading : listPending;
  const setListInert = useCallback((node: HTMLDivElement | null) => {
    if (node) node.inert = pending;
  }, [pending]);
  const data = useMemo(() => {
    if (!selectionView) return listData;
    if (!checkedRows) return;
    const { pageSize } = selectionView;
    const total = checkedRows.length;
    const page = Math.min(selectionView.page, Math.max(1, Math.ceil(total / pageSize)));
    return { items: checkedRows.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total };
  }, [selectionView, checkedRows, listData]);
  const { data: privateTasks = emptyTasks } = usePrivateTasks();
  const privateTasksByNif = useMemo(
    () => indexTasksByContractNif(privateTasks.filter(task => task.kind !== "note")),
    [privateTasks]
  );

  // Prefetch next page for a smoother offline experience
  const queryClient = useQueryClient();
  const [pendingSync, setPendingSync] = useState(getPendingOutbox);
  const [connected, setSyncOnline] = useState(navigator.onLine);
  const restricted = useSupabaseRestriction();
  const syncOnline = connected && !restricted;
  useEffect(() => {
    const refresh = () => {
      const next = getPendingOutbox();
      setPendingSync(previous => !previous.length && !next.length ? previous : next);
      setSyncOnline(navigator.onLine);
    };
    window.addEventListener("contribution-offline-sync", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      window.removeEventListener("contribution-offline-sync", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);
  const retryContractSync = async () => {
    await syncSupabaseOutbox();
    await queryClient.invalidateQueries({ queryKey: ["contracts"] });
  };
  useEffect(() => {
    if (!filteredData || isFetching || wider.expanded || filtersLoading) return;
    const lastPage = Math.max(1, Math.ceil(filteredData.total / pageSize));
    if (page > lastPage) setPage(lastPage);
  }, [filteredData, isFetching, page, pageSize, wider.expanded, filtersLoading]);
  useEffect(() => {
    // Prioritize refreshing the visible cached page before using the network
    // for speculative work.
    if (!needsAll && !wider.expanded && !pending && !isFetching && filteredData && filteredData.page * filteredData.pageSize < filteredData.total) {
      const nextPageParams = { ...queryParams, page: page + 1 };
      queryClient.prefetchQuery({
        queryKey: ["contracts", nextPageParams],
        queryFn: () => fetchContractsList(nextPageParams),
      });
    }
  }, [filteredData, isFetching, pending, page, queryParams, queryClient, wider.expanded, needsAll]);

  const printJob = usePrintJob();
  const changeContractsStatus = useChangeContractsStatus();
  const changeContractsDuration = useChangeContractsDuration();
  const deleteContracts = useDeleteContracts();
  const [attachmentContract, setAttachmentContract] = useState<Contract | null>(null);
  const updateContractComment = useUpdateContractComment();
  const createTag = useCreateTag();
  const changeTag = useChangeContractTagAssignments();
  const userMap = useMemo(() => {
    const map: Record<string, string> = {};
    appUsers.forEach(u => {
      map[u.id] = u.fullName;
    });
    return map;
  }, [appUsers]);

  const items = data?.items ?? [];
  const cardEdit = useContractCardEdit(!isMobile && can("contracts.edit"), items, salaryGrid, institutionsData, {
    spelling, addresses: addressesData, lists: listsByContract, onBlocked: setActionError,
    showAddress: id => { if (!isExpanded(id)) toggleExpanded(id); }
  });
  const pendingGroup = useRef<number>();
  function changePage(page: number, groupStart?: number) {
    if (!cardEdit.leavePage()) return;
    pendingGroup.current = groupStart;
    if (groupStart === undefined) pageRef.current?.closest(".main")?.scrollTo({ top: 0 });
    if (selectionView) setSelectionView({ ...selectionView, page });
    else if (wider.expanded && !wider.failed) wider.setPage(page);
    else setPage(page);
  }
  useLayoutEffect(() => {
    if (!data || pending || pendingGroup.current === undefined) return;
    scrollToContractGroup(pendingGroup.current);
    pendingGroup.current = undefined;
  }, [data, pending]);

  const rowRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!returnRow || !data || pending || (!selectionView && (wider.loading || isFetching))) return;
    if (returnRow.moved && returnRow.page !== data.page && returnRow.page <= Math.ceil(data.total / data.pageSize)) {
      if (selectionView) setSelectionView({ ...selectionView, page: returnRow.page });
      else if (wider.expanded && !wider.failed) wider.setPage(returnRow.page);
      else setPage(returnRow.page);
      return;
    }
    const frame = requestAnimationFrame(() => {
      const row = rowRef.current;
      if (row) {
        if (returnRow.moved) row.scrollIntoView({ block: "nearest" });
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        row.animate?.([{ outline: "2px solid #3275ca", outlineOffset: "-2px" },
          { outline: "2px solid transparent", outlineOffset: "-2px" }], reduced ? 0 : 1800);
      }
      setReturnRow(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [returnRow, data, pending, wider.loading, wider.expanded, isFetching, selectionView, setSelectionView, setPage, setReturnRow]);

  function openResult(id: string, edit = false) {
    if (!data) return;
    const cursor: ContractCursor = {
      params: selectionView ? { workspaceId, pageSize: selectionView.pageSize } : queryParams,
      ids: (allMatches ?? items).map(item => item.id),
      page: data.page, total: data.total, expanded: Boolean(allMatches), dossier, lotId: lot?.id
    };
    setReturnRow({ id, page: data.page, moved: false });
    navigate(`/app/contrats/${id}${edit ? "/modifier" : ""}`, { state: { cursor, owner } });
  }

  const contextContract = contextMenu ? items.find(contract => contract.id === contextMenu.id) : undefined;
  const contextLot = contextContract && listsByContract.get(contextContract.id);
  const contextTargetIds = contextMenu?.scope === "selection" ? selected : contextContract ? [contextContract.id] : [];
  const tagContracts = selectionTagsOpen
    ? selectedContracts
    : contextContract ? [contextContract] : [];
  const tagAssignments = new Map<string, { tag: Tag; contractIds: Set<string> }>();
  for (const contract of tagContracts) {
    for (const tag of contract.tags ?? []) {
      const assignment = tagAssignments.get(tag.id) ?? { tag, contractIds: new Set<string>() };
      assignment.contractIds.add(contract.id);
      tagAssignments.set(tag.id, assignment);
    }
  }
  const tagSelectionIncomplete = selectionTagsOpen && tagContracts.length !== selected.length;
  const tagActionsDisabled = tagSelectionIncomplete || changeTag.isPending || createTag.isPending;
  const normalizedTagSearch = tagSearch.trim().toLocaleLowerCase("fr");
  const matchesTagSearch = (tag: Tag) => tag.name.toLocaleLowerCase("fr").includes(normalizedTagSearch);
  const assignedTags = Array.from(tagAssignments.values(), assignment => assignment.tag)
    .filter(tag => !isBulkTagContext || matchesTagSearch(tag));
  const contextTagOptions = tags.filter(
    tag => tagAssignments.get(tag.id)?.contractIds.size !== contextTargetIds.length && matchesTagSearch(tag)
  );
  const exactContextTag = normalizedTagSearch
    ? tags.find(
        (tag) => tag.name.trim().toLocaleLowerCase("fr") === normalizedTagSearch
      )
    : undefined;
  const activeCommentContract = commentOpen
    ? items.find((contract) => contract.id === commentOpen) ?? null
    : null;
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const pageSelected = items.length > 0 && items.every(contract => selectedIds.has(contract.id));
  const canExtendPage = !selectionView && data && data.total > items.length && pageSelected && !pending && !wider.loading && !deleteContracts.isPending;
  // Other pages count as matches. Only warn for contracts outside the entire result set.
  const offPage = useMemo(() => {
    if (!selected.length || showingSelection || !data) return [];
    const visible = new Set(data.items.map(contract => contract.id));
    return selected.filter(id => !visible.has(id));
  }, [data, selected, showingSelection]);
  const otherMatches = useMemo(() => {
    if (!offPage.length || data?.total === data?.items.length) return 0;
    if (!allMatches) return undefined;
    const matching = new Set(allMatches.map(contract => contract.id));
    return offPage.filter(id => matching.has(id)).length;
  }, [offPage, data, allMatches]);
  // Checking another visible row should not refetch all the previous pages.
  const countQueries = otherMatches === undefined && !pending && !wider.loading && !filtersLoading ? [{
    queryKey: ["contracts", "checkedMatches", { ...queryParams, page: 1, pageSize: 1 }, offPage],
    queryFn: async () => {
      const lotIds = queryParams.includeIds && new Set(queryParams.includeIds);
      const includeIds = lotIds ? offPage.filter(id => lotIds.has(id)) : offPage;
      if (!includeIds.length) return 0;
      return (await fetchContractsList({ ...queryParams, includeIds, page: 1, pageSize: 1 })).total;
    },
    gcTime: 0,
    networkMode: "always" as const,
    retry: false
  }] : [];
  const [checkedMatches] = useQueries({ queries: countQueries });
  const offPageMatches = otherMatches ?? checkedMatches?.data;
  const outsideCount = pending || wider.loading || offPageMatches === undefined ? 0 : offPage.length - offPageMatches;
  const canSelectResults = canExtendPage && (checkedMatches?.isError || selected.length - outsideCount < data.total);
  const dossiersById = useMemo(
    () => new Map(dossiers.map((dossier) => [dossier.id, dossier])),
    [dossiers]
  );
  const advancedFilterCount = extraChips.length + listFilterCount + Number(Boolean(lotPresence))
    + Number(selectedPositions.length > 0) + Number(personnelTypes.length > 0);
  const isTodayFilterActive = dateFilterMode === "day" && dateFilterDate === getTodayDateInputValue();
  const hasActiveFilters = canInvert || fiscalYearFilter !== currentFiscalYear;
  const activeDossier = folder.ids.length === 1 ? dossiersById.get(folder.ids[0]) : undefined;
  const folderSummary = !folder.mode ? "" : folder.mode === "without" ? "Sans dossier"
    : !folder.ids.length ? "Avec dossier" : folder.ids.length > 1 ? folder.ids.length + " dossiers"
    : "Dossier · " + (dossierTrail(dossiersById, folder.ids[0]).map(item => item.name).join(" / ") || "Sélection");
  const hasFilterChips = tagFilterIds.length > 0 || (!showAdvancedFilters && (folder.mode || needsLots || hasExtra ||
    [selectedAssignments, selectedPositions, personnelTypes, selectedDurations, selectedDepartments, selectedCommunes]
      .some(values => values.length > 0)));

  function showFirstFilteredPage() {
    // A card shortcut can reapply the same filter, even from the selection-only view.
    if (view) {
      previousView.current = null;
      setSelectionView(null);
    }
    setPage(1);
    const main = pageRef.current?.closest(".main");
    if (main) main.scrollTop = 0;
  }

  function applyTagFilters(ids: string[]) {
    setTagFilterIds(ids);
    showFirstFilteredPage();
  }

  function toggleTagFilter(id: string) {
    applyTagFilters(tagFilterIds.includes(id) ? tagFilterIds.filter(value => value !== id) : [...tagFilterIds, id]);
  }

  function applyTagFilter(id: string) {
    applyTagFilters([id]);
  }

  function applyLotFilter(filter: LotFilter) {
    setLotFilter(filter);
    showFirstFilteredPage();
    setContextMenu(null);
  }

  function applyDateFilter(mode: ContractDateFilterMode, start = getTodayDateInputValue(), end = start) {
    if (mode === "day") setDateFilterDate(start);
    if (mode === "day" || mode === "range") {
      setDateFilterStart(start);
      setDateFilterEnd(end);
    }
    setDateFilterMode(mode);
    setPage(1);
  }

  function clearFilters() {
    setInvertFilters(false);
    setExtra(emptyExtraFilters);
    const today = getTodayDateInputValue();
    setStatusFilter([]);
    setDossierFilter(allDossiers);
    setLotFilter([]);
    setTagFilterIds(null);
    setDateFilterMode("all");
    setFiscalYearFilter(currentFiscalYear);
    setDateFilterDate(today);
    setDateFilterStart(today);
    setDateFilterEnd(today);
    setQuery("");
    setSelectedAssignments([]);
    setSelectedPositions([]);
    setPersonnelTypes([]);
    setSelectedDurations([]);
    setSelectedUserIds([]);
    setSelectedDepartments([]);
    setSelectedCommunes([]);
    setPage(1);
    setContextMenu(null);
  }

  function isExpanded(id: string) {
    return expandedIds.includes(id);
  }

  function toggleExpanded(id: string) {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSelection(id: string) {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSelectPage() {
    const pageIds = items.map(contract => contract.id);
    if (pageSelected) {
      const pageIdSet = new Set(pageIds);
      setSelected(previous => previous.filter(id => !pageIdSet.has(id)));
      return;
    }
    setSelected(previous => Array.from(new Set([...previous, ...pageIds])));
  }

  async function selectAllResults(button: HTMLButtonElement) {
    if (!data || !canSelectResults || pending || selectingResults) return;
    const request = new AbortController();
    resultSelectionRequest.current = request;
    setSelectingResults(true);
    setActionError(null);
    try {
      const matchingItems = allMatches ?? (await fetchContractsList({ ...queryParams, page: 1, all: true })).items;
      if (request.signal.aborted) return;
      const ids = Array.from(new Set(matchingItems.map(contract => contract.id)));
      if (ids.length !== data.total) {
        void queryClient.invalidateQueries({ queryKey: ["contracts", listParams], exact: true });
        throw new Error("Le nombre de résultats a changé.");
      }
      if (document.activeElement === button) selectPageCheckbox.current?.focus();
      setSelected(previous => Array.from(new Set([...previous, ...ids])));
      setContextMenu(null);
    } catch {
      if (!request.signal.aborted) setActionError("Impossible de sélectionner tous les résultats. Réessaie.");
    } finally {
      if (resultSelectionRequest.current === request) {
        resultSelectionRequest.current = null;
        if (!request.signal.aborted) setSelectingResults(false);
      }
    }
  }

  async function handlePrint(ids: string[]) {
    if (isMobile || ids.length === 0) return;
    let orderedIds = ids;
    if (ids.length > 1) {
      const selectedIdSet = new Set(ids);
      const visibleSelection = items.filter((contract) => selectedIdSet.has(contract.id));
      orderedIds = visibleSelection.length === ids.length
        ? visibleSelection.map((contract) => contract.id)
        : sortContracts(
            await getDataProvider().contracts.getByIds(ids, workspaceId),
            sort
          ).map((contract) => contract.id);
    }
    printJob.mutate({ workspaceId, ids: orderedIds });
    navigate(`/app/contrats/print?ids=${orderedIds.join(",")}`, { state: { fromSelection: ids === selected } });
  }

  async function handlePrintSelectedList() {
    if (!hasSelection || !can("contracts.print")) return;
    listPrintRequest.current?.abort();
    const request = new AbortController();
    listPrintRequest.current = request;
    setActionError(null);
    try {
      const ids = new Set(selected);
      const visible = items.filter(contract => ids.has(contract.id));
      const contracts = visible.length === ids.size
        ? visible
        : await getDataProvider().contracts.getByIds(selected, workspaceId);
      if (request.signal.aborted) return;
      if (contracts.length !== ids.size) {
        setActionError("Certains contrats sélectionnés ne sont plus disponibles.");
        return;
      }
      const cleanup = printContractList(sortContracts(contracts, "name_asc"), printed => {
        if (listPrintRequest.current !== request) return;
        listPrintRequest.current = null;
        if (printed) pausePrintedSelection();
      });
      request.signal.addEventListener("abort", cleanup, { once: true });
    } catch {
      if (!request.signal.aborted) setActionError("Impossible d’imprimer la liste des contrats sélectionnés.");
    }
  }

  function buildExportRowsFromContracts(
    contracts: Contract[],
    positions: typeof positionsData,
    institutions: typeof institutionsData,
    addresses: typeof addressesData
  ) {
    const positionPrefixes = new Map(
      positions.map((position) => [normalizeSuggestionGrammarValue(position.label), position.prefix ?? null])
    );
    const institutionPrefixes = new Map(
      institutions.map((institution) => [normalizeSuggestionGrammarValue(institution.label), institution.prefix ?? null])
    );
    const addressPrefixes = new Map(
      addresses.map((address) => [normalizeSuggestionGrammarValue(address.label), address.prefix ?? null])
    );
    return [
      ["sexe", "Nom", "Prenom", "Nif", "Ninu", "Poste", "Affectation", "Salaire en chiffre", "Salaire en Lettre", "Durée", "Adresse"],
      ...contracts.map((contract) => [
        contract.gender,
        contract.lastName,
        contract.firstName,
        contract.nif ?? "",
        contract.ninu ?? "",
        exportWithPrepositions
          ? applySuggestionPrefix(
              genderedTitle(salaryGrid, contract.position, contract.gender),
              "position",
              positionPrefixes.get(normalizeSuggestionGrammarValue(contract.position))
            )
          : genderedTitle(salaryGrid, contract.position, contract.gender),
        exportWithPrepositions
          ? formatInstitutionAssignment(
              contract.assignment,
              institutionPrepositions,
              institutionPrefixes.get(normalizeSuggestionGrammarValue(contract.assignment))
            )
          : contract.assignment,
        contract.salaryNumber,
        numberToFrenchWords(contract.salaryNumber),
        contract.durationMonths,
        exportWithPrepositions
          ? applySuggestionPrefix(
              contract.address,
              "address",
              addressPrefixes.get(normalizeSuggestionGrammarValue(contract.address))
            )
          : contract.address
      ])
    ] satisfies ExcelCellValue[][];
  }

  async function buildExportRows() {
    const provider = getDataProvider();
    const [contracts, positions, institutions, addresses] = await Promise.all([
      provider.contracts.getByIds(selected, workspaceId),
      Promise.resolve(gridPositions(salaryGrid)),
      provider.suggestions.getInstitutions(workspaceId),
      provider.suggestions.getAddresses(workspaceId)
    ]);
    return buildExportRowsFromContracts(contracts, positions, institutions, addresses);
  }

  function copyTextWithTextarea(text: string) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    return copied;
  }

  async function copyTextToClipboard(text: string) {
    if (copyTextWithTextarea(text)) {
      return;
    }

    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }

    throw new Error("Clipboard copy failed");
  }

  async function handleExportExcel() {
    if (!can("contracts.export")) return;
    if (selected.length === 0) return;
    setActionMessage(null);
    setActionError(null);
    try {
      const rows = await buildExportRows();
      const blob = createExcelWorkbookBlob("Contrats", rows);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `contrats_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error(error);
      setActionError("Impossible d'exporter les contrats en Excel.");
    }
  }

  async function handleCopyExcelData() {
    if (!can("contracts.export")) return;
    if (selected.length === 0) return;
    setActionMessage(null);
    setActionError(null);
    try {
      const contractsById = new Map(items.map((contract) => [contract.id, contract]));
      const selectedContracts = selected
        .map((id) => contractsById.get(id))
        .filter((contract): contract is Contract => Boolean(contract));
      const rows =
        selectedContracts.length === selected.length
          ? buildExportRowsFromContracts(selectedContracts, positionsData, institutionsData, addressesData)
          : await buildExportRows();
      await copyTextToClipboard(createExcelClipboardText(rows));
      setActionMessage(`${selected.length} contrat(s) copié(s). Collez maintenant dans Excel.`);
    } catch (error) {
      console.error(error);
      setActionError("Impossible de copier les données pour Excel.");
    }
  }

  function openDossierPicker(ids: string[]) {
    if (!can("dossiers.manage") || !ids.length) return;
    setContextMenu(null);
    setActionMessage(null);
    setActionError(null);
    setDossierPickerIds(ids);
  }

  async function handleChangeStatus(ids: string[], newStatus: ContractStatus) {
    if (!can("contracts.change_status")) return;
    if (ids.length === 0) return;
    setActionMessage(null);
    setActionError(null);
    try {
      const updatedCount = await changeContractsStatus.mutateAsync({
        workspaceId,
        contractIds: ids,
        status: newStatus
      });
      const label = getContractStatusLabel(newStatus);
      setActionMessage(`${updatedCount} contrat(s) passé(s) à l’étape "${label}".${syncOnline ? "" : " Changement enregistré sur cet appareil ; synchronisation au retour de la connexion."}`);
    } catch (error) {
      console.error(error);
      setActionError("Impossible de modifier l’étape des contrats sélectionnés.");
    }
  }

  async function handleAppendComment() {
    const text = bulkComment.trim();
    if (!text || !selected.length || appendComments.isPending || !can("contracts.edit")) return;
    setActionMessage(null);
    setActionError(null);
    try {
      const saved = await appendComments.mutateAsync({ workspaceId, ids: selected, text });
      const missed = selected.length - saved.size;
      if (missed) {
        keepFailed(selected, selected.filter(id => !saved.has(id)));
        setActionError(`Commentaire non ajouté à ${missed} contrat(s). Vous pouvez réessayer.`);
        return;
      }
      setBulkComment("");
      setActionMessage(`Commentaire ajouté à ${saved.size} contrat${saved.size > 1 ? "s" : ""}.`);
    } catch {
      setActionError("Impossible d’ajouter le commentaire aux contrats sélectionnés.");
    }
  }

  async function handleApplyBulkDuration() {
    if (!can("contracts.edit")) return;
    if (selected.length === 0 || !bulkDuration) return;
    setActionMessage(null);
    setActionError(null);
    try {
      await changeContractsDuration.mutateAsync({
        workspaceId,
        contractIds: selected,
        durationMonths: Number(bulkDuration)
      });
      setActionMessage(`${selected.length} contrat(s) mis à jour avec une durée de ${bulkDuration} mois.`);
      setBulkDuration("");
      setContextMenu(null);
    } catch (error) {
      console.error(error);
      setActionError("Impossible de modifier la durée des contrats sélectionnés.");
    }
  }

  function handleContextMenu(
    event: React.MouseEvent<HTMLDivElement>,
    contractId: string
  ) {
    event.preventDefault();
    setContextMenu({
      id: contractId,
      x: event.clientX,
      y: event.clientY,
      scope: selected.includes(contractId) ? "selection" : undefined
    });
    setMenuView("main");
    setTagSearch("");
  }

  function toggleContextMenu(event: React.MouseEvent<HTMLButtonElement>, id: string, view: ContractMenuView | "card" = "main") {
    event.stopPropagation();
    const trigger = event.currentTarget;
    if (contextMenu?.trigger === trigger) {
      setContextMenu(null);
      return;
    }
    const selection = id === "selection-actions";
    const mouse = event.detail > 0 && (event.nativeEvent as PointerEvent).pointerType === "mouse" && supportsBadgeDoubleClick(isMobile);
    setContextMenu({
      id, trigger,
      cardMenu: view === "card" ? (mouse ? "mouse" : "accessible") : undefined,
      scope: selection || (view === "card" && selected.includes(id)) ? "selection" : undefined
    });
    setMenuView(view === "card" ? "main" : view);
    setTagSearch("");
  }

  function handleChangeTag(tag: Tag, action: "add" | "remove") {
    const assignedIds = tagAssignments.get(tag.id)?.contractIds;
    const contractIds = contextTargetIds.filter(id =>
      action === "remove" ? assignedIds?.has(id) : !assignedIds?.has(id)
    );
    return changeTagsOnContracts(tag, action, contractIds, contextTargetIds);
  }

  async function changeTagsOnContracts(tag: Tag, action: "add" | "remove", contractIds: string[], targets = contractIds) {
    if (!can("contracts.edit") || contractIds.length === 0) return;
    setActionMessage(null);
    setActionError(null);

    const saved = await changeTag.mutateAsync({ action, workspaceId, contractIds, tagId: tag.id }).catch(error => {
      console.error(error);
      return new Set<string>();
    });
    const failed = contractIds.filter(id => !saved.has(id));
    const failureCount = failed.length;
    const successCount = saved.size;

    if (failureCount === 0) {
      setContextMenu(null);
      setTagSearch("");
      const count = `${successCount} contrat${successCount > 1 ? "s" : ""}`;
      setActionMessage(action === "remove"
        ? `Post-it « ${tag.name} » retiré de ${count}.`
        : `Post-it « ${tag.name} » ajouté à ${count}.`);
      return;
    }

    keepFailed(targets, failed);
    const failures = `${failureCount} contrat${failureCount > 1 ? "s" : ""} sur ${contractIds.length}.`;
    setActionError(action === "remove"
      ? `Impossible de retirer le Post-it « ${tag.name} » de ${failures}`
      : `Impossible d’ajouter le Post-it « ${tag.name} » à ${failures}`);
  }

  async function handleCreateAndAssignTag() {
    if (
      contextTargetIds.length === 0 ||
      tagActionsDisabled ||
      !normalizedTagSearch ||
      !can("contracts.edit")
    ) return;

    if (exactContextTag) {
      await handleChangeTag(exactContextTag, "add");
      return;
    }

    setActionMessage(null);
    setActionError(null);
    try {
      const newTag = await createTag.mutateAsync({
        workspaceId,
        name: tagSearch.trim()
      });
      await handleChangeTag(newTag, "add");
    } catch (error) {
      console.error(error);
      setActionError("Impossible de créer et d'ajouter le Post-it.");
    }
  }

  function escapeHtml(value: string) {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function buildAssignmentLetterHtml(contract: Contract) {
    const fullName = `${contract.lastName} ${contract.firstName}`.trim();
    const title = contract.gender === "Femme" ? "Madame" : "Monsieur";
    const nif = contract.nif ? `NIF: ${contract.nif}` : "";
    const ninu = contract.ninu ? `NINU: ${contract.ninu}` : "";
    const salary = `${formatCurrency(contract.salaryNumber)} (${numberToFrenchWords(contract.salaryNumber)})`;
    const address = contract.address || "—";
    const dateLabel = new Date().toLocaleDateString("fr-FR");

    return `<!DOCTYPE html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Lettre d'affectation</title>
    <style>
      @page { size: letter; margin: 0.7in; }
      * { box-sizing: border-box; }
      body { margin: 0; font-family: "Georgia", "Times New Roman", serif; color: #0f172a; background: #fff; }
      .toolbar { display: flex; justify-content: flex-end; margin-bottom: 16px; }
      .toolbar button { border: 1px solid #cbd5f5; background: #eef2ff; color: #1e3a8a; padding: 6px 12px; border-radius: 6px; cursor: pointer; }
      .page { min-height: 10.5in; }
      h1 { text-align: center; font-size: 18px; margin: 12px 0 20px; text-transform: uppercase; letter-spacing: 0.08em; }
      .meta { font-size: 12px; color: #475569; display: flex; justify-content: space-between; margin-bottom: 20px; }
      .block { margin-bottom: 16px; line-height: 1.6; }
      .signature { margin-top: 48px; display: flex; justify-content: space-between; font-size: 12px; color: #475569; }
      .signature div { width: 45%; border-top: 1px solid #cbd5f5; padding-top: 6px; text-align: center; }
      @media print { .toolbar { display: none; } }
    </style>
  </head>
  <body>
    <div class="toolbar">
      <button onclick="window.print()">Imprimer</button>
    </div>
    <div class="page">
      <h1>Lettre d'affectation</h1>
      <div class="meta">
        <div>Date: ${escapeHtml(dateLabel)}</div>
        <div>${escapeHtml(nif)} ${escapeHtml(ninu)}</div>
      </div>
      <div class="block">
        Nous informons que ${escapeHtml(title)} <strong>${escapeHtml(fullName)}</strong> est affecté(e)
        au poste de <strong>${escapeHtml(contract.position || "—")}</strong>, à
        <strong>${escapeHtml(contract.assignment || "—")}</strong>.
      </div>
      <div class="block">
        Adresse déclarée: ${escapeHtml(address)}.
      </div>
      <div class="block">
        Salaire de référence: <strong>${escapeHtml(salary)}</strong>.
      </div>
      <div class="signature">
        <div>Responsable RH</div>
        <div>Signature</div>
      </div>
    </div>
  </body>
</html>`;
  }

  function handleAssignmentLetter(contract: Contract) {
    const letterHtml = buildAssignmentLetterHtml(contract);
    const letterWindow = window.open("", "_blank", "noopener,noreferrer");
    if (!letterWindow) {
      setActionError("Impossible d'ouvrir la lettre d'affectation.");
      return;
    }
    letterWindow.document.open();
    letterWindow.document.write(letterHtml);
    letterWindow.document.close();
  }

  async function handleDeleteContracts(ids: string[]) {
    if (!ids.length || !can("contracts.delete") || deleteContracts.isPending || selectingResults) return;
    setContextMenu(null);
    const target = ids.length === 1 ? "ce contrat" : `les ${ids.length} contrats sélectionnés`;
    if (!window.confirm(`Mettre ${target} dans la corbeille ?`)) return;
    setActionError(null);
    setActionMessage(null);
    const deleted = await deleteContracts.mutateAsync({ ids, workspaceId });
    if (deleted.size) {
      for (const id of pinnedContracts.ids) {
        if (deleted.has(id)) pinnedContracts.forget(id);
      }
      forgetDeleted(deleted);
    }
    const failed = ids.length - deleted.size;
    if (failed) {
      setActionError(ids.length === 1 ? "Impossible de supprimer ce contrat." :
        `La mise à la corbeille a échoué pour ${failed} contrat${failed > 1 ? "s" : ""} sur ${ids.length}.`);
    } else {
      setActionMessage(ids.length === 1 ? "Contrat mis dans la corbeille." : `${deleted.size} contrats mis dans la corbeille.`);
    }
  }

  function renderPrintHistoryButton() {
    if (isMobile) return null;
    return (
      <button type="button" className="contracts-import" onClick={() => navigate("/app/contrats/historique-impressions")}>
        <span className="material-symbols-rounded icon" aria-hidden="true">receipt_long</span>
        <span>Historique d'Impressions</span>
      </button>
    );
  }

  // A menu or a keystroke should only update cards whose displayed state changed.
  const rowOptions = useMemo(() => ({
    isMobile, spelling, salaryGridData, ministerRegistry, restrictions: restrictions.byNif, stepInFooter,
    currentFiscalYear, fiscalYearFilter, userMap, privateTasksByNif, folder, dossiersById, lotUnavailable,
    selectingPages, pendingBadgeClick, pendingSync, syncOnline, pinning: pinnedContracts.isPending,
    tagsDisabled: changeTag.isPending || createTag.isPending
  }), [
    isMobile, spelling, salaryGridData, ministerRegistry, restrictions.byNif, stepInFooter,
    currentFiscalYear, fiscalYearFilter, userMap, privateTasksByNif, folder, dossiersById, lotUnavailable,
    selectingPages, pendingSync, syncOnline, pinnedContracts.isPending,
    changeTag.isPending, createTag.isPending
  ]);
  // Keep actions on unchanged cards bound to the latest committed selection, editor and filters.
  const actions: RowEvents = {
    navigate, handleContextMenu, toggleContextMenu, toggleSelection, openResult, handlePrint,
    startEdit: cardEdit.start, setAttachmentContract, setCommentOpen, retryContractSync,
    applyTagFilter, applyLotFilter, assignLot, openDossierPicker, changeDossierFilter,
    removeTag: (tag, id) => void changeTagsOnContracts(tag, "remove", [id]),
    togglePin: id => void pinnedContracts.toggle(id).catch(error => {
      setActionError(error instanceof Error ? error.message : "Épinglage impossible.");
    }),
    togglePhone: id => setPhoneSelection(previous =>
      previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id]),
    roadmap: (id, name) => setRoadmap({ ids: [id], name, single: true })
  };
  const rowEvents = useRef(actions);
  useLayoutEffect(() => { rowEvents.current = actions; });

  const pagination = data && {
    page: data.page,
    pageSize: data.pageSize,
    total: data.total,
    onPageChange: changePage,
    pageSizeOptions: isMobile ? undefined : CONTRACT_PAGE_SIZE_OPTIONS,
    onPageSizeChange: (size: number) => { if (cardEdit.leavePage()) handlePageSizeChange(size); }
  };
  const canPaginate = pagination && pagination.total > (pagination.pageSizeOptions?.[0] ?? pagination.pageSize);
  // Keep the shortcut on the requested page while the list displays its previous snapshot.
  const loadingPage = pending && !selectionView && !wider.expanded;

  return (
    <div ref={pageRef} className="page-container contracts-page">
      {roadmap && <DossierRoadmap contractIds={roadmap.ids} name={roadmap.name} workspaceId={workspaceId}
        pages={roadmap.ids.length === 1 ? pagesByContract.get(roadmap.ids[0]) ?? [] : []}
        onSelect={isMobile && roadmap.single ? () => {
          setPhoneSelection(roadmap.ids);
          setRoadmap(null);
        } : undefined}
        onClose={() => setRoadmap(null)} onSaved={ids => {
          roadmaps.saved(roadmap.ids, ids);
          setRoadmap(null);
          setPhoneSelection([]);
          setActionMessage("Feuille de route enregistrée.");
        }} />}
      {selectingPages && <div className="phone-roadmap-selection">
        <button type="button" className="btn btn-primary" onClick={() => openSharedRoadmap(phoneSelection)}>
          <Camera size={18} />Feuille de route ({phoneSelection.length})
        </button>
        <button type="button" className="dossiers-icon-button" aria-label="Annuler la sélection" onClick={() => setPhoneSelection([])}><X size={18} /></button>
      </div>}
      {cardEdit.guard}
      {listsQuery.isError && <p className="list-notice" role="status">Lots non actualisés : {listError(listsQuery.error)} <button className="btn btn-outline" onClick={() => void listsQuery.refetch()}>Réessayer</button></p>}
      <header ref={headerRef} className="section-header contracts-page-header"
        onFocus={event => {
          // Keep a pressed button under the pointer until its click is dispatched.
          if (!event.target.matches("button:active")) expandToolbar();
        }}
        onBlur={event => {
          const header = event.currentTarget;
          if (isMobile || header.contains(event.relatedTarget) ||
              header.querySelector('button:active, [aria-haspopup][aria-expanded="true"]')) return;
          if ((header.closest(".main")?.scrollTop ?? 0) > 0) header.dataset.size = "compact";
        }}
        onClickCapture={event => {
          if (event.currentTarget.matches(":focus-within")) expandToolbar();
        }}>
        <div className="contracts-toolbar-frame">
        <div className="toolbar-unified contracts-filter-toolbar">
          <div className={`contracts-controls-row${showingSelection ? " selection-only" : ""}`}>
            <div className={isMobile ? "mobile-contract-scope" : "view-switch-unified"} role="group" aria-label="Vue des contrats">
              <ContractsScopeButton
                active={!showingSelection}
                showAll={showAll}
                onSelect={selectContractsScope}
                fiscalYear={fiscalYearFilter}
                onYearChange={year => { setFiscalYearFilter(year); setPage(1); }}
                users={{
                  label: "Utilisateurs", options: userFilterOptions.map(option => option.id),
                  getOptionLabel: userFilterLabel, searchable: false, compactActions: true, columns: 2,
                  selectedValues: selectedUserIds, onChange: values => selectContractsScope(true, values)
                }}
              />
              <span
                className="contracts-total-badge"
                role="status"
                aria-label="Nombre de contrats"
                aria-busy={selectionView ? pending : pending || isFetching || wider.loading}
              >
                {data ? <AnimatedCount value={data.total} format={formatContractTotal} /> : "…"}
                {canPaginate && <PaginationShortcut {...pagination}
                  page={loadingPage ? page : pagination.page}
                  pageSize={loadingPage ? pageSize : pagination.pageSize}
                />}
              </span>
            </div>
            {!showingSelection && <>
              <div className={isMobile ? "mobile-contract-search" : "contracts-sort-search"}>
                {(!isMobile || showAdvancedFilters) && <button type="button" className="toolbar-action-button contracts-sort-button"
                  aria-haspopup="menu" aria-expanded={contextMenu?.id === "sort-trigger"} onClick={(e) => toggleContextMenu(e, "sort-trigger")}>
                  <ArrowDownWideNarrow size={16} aria-hidden="true" /><span>Trier</span>
                </button>}
                <div className="search-field-unified contracts-search-field">
                  <Search className="icon" size={18} aria-hidden="true" />
                  <input
                    type="search"
                    className="input"
                    aria-label="Rechercher par nom, NIF ou NINU"
                    title="Rechercher par nom, NIF ou NINU"
                    placeholder={isMobile ? "Nom, NIF ou NINU" : "Chercher…"}
                    value={query}
                    onChange={(e) => { setQuery(e.target.value); setPage(1); }}
                  />
                </div>
              </div>
              <div className={isMobile ? "mobile-contract-filters" : "contracts-toolbar-actions"} role="group" aria-label="Filtres">
                {(!isMobile || showAdvancedFilters) && <>
                <button
                  type="button"
                  className={`toolbar-action-button ${isTodayFilterActive ? "active" : ""}`}
                  aria-pressed={isTodayFilterActive}
                  onClick={() => {
                    setDateFilterDate(getTodayDateInputValue());
                    setDateFilterMode(isTodayFilterActive ? "all" : "day");
                    setPage(1);
                    setContextMenu(null);
                  }}
                >
                  <span className="material-symbols-rounded" aria-hidden="true">today</span><span>Aujourd'hui</span>
                </button>
                <button ref={tagFilterRef} className={`toolbar-action-button ${tagFilterIds.length ? "active" : ""}`}
                  aria-keyshortcuts="#" aria-haspopup="menu" aria-expanded={contextMenu?.id === "tag-filter-trigger"}
                  onClick={event => toggleContextMenu(event, "tag-filter-trigger")}>
                  <StickyNote size={17} aria-hidden="true" /><span>Post-it</span>
                </button>
                </>}
                <button
                  className={`toolbar-action-button ${showAdvancedFilters || advancedFilterCount > 0 ? "active" : ""}`}
                  onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
                  aria-expanded={showAdvancedFilters}
                  aria-controls="contract-advanced-filters"
                >
                  <FilterIcon /><span>Filtres</span>
                  {advancedFilterCount > 0 && <span className="contract-filter-count">{advancedFilterCount}</span>}
                </button>
                {canInvert && (!isMobile || showAdvancedFilters || inverted) && <button
                  type="button"
                  className="toolbar-action-button contracts-invert-button"
                  aria-label="Inverser les filtres"
                  title={inverted ? "Rétablir les filtres" : "Inverser les filtres"}
                  aria-pressed={inverted}
                  onClick={() => {
                    setInvertFilters(!inverted);
                    setPage(1);
                    setContextMenu(null);
                  }}
                >
                  <ArrowLeftRight size={18} aria-hidden="true" />
                </button>}
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  className="icon-btn contracts-reset-button"
                  aria-label="Réinitialiser"
                  title="Réinitialiser les filtres"
                  onClick={clearFilters}
                >
                  <span className="material-symbols-rounded" aria-hidden="true">restart_alt</span>
                </button>
              )}
            </>}
            {!isMobile && can("contracts.create") ? (
              <button
                type="button"
                className="btn btn-primary contracts-new-button"
                aria-label="Nouveau contrat"
                title="Nouveau contrat"
                onClick={() => navigate("/app/contrats/nouveau")}
              >
                <span className="material-symbols-rounded icon" aria-hidden="true">add</span>
                <span className="contracts-new-label">Nouveau contrat</span>
              </button>
            ) : null}
          </div>
          {!showingSelection && <>
            {showAdvancedFilters && (
              <ContractExtraFilters filters={extra} change={changeExtra}
                folders={{ dossiers, filter: folder, summary: folderSummary, onChange: changeDossierFilter }}
                restrictionRows={restrictions.rows} restrictionsReady={restrictions.downloaded}
                grid={salaryGridData} yearParams={yearParams}
                lots={{
                  label: "Lots", icon: Layers, value: lotSummary,
                  clear: () => applyLotFilter([]),
                  render: () => <LotOptions lists={listsQuery.data ?? []} workspaceId={workspaceId} userId={userId}
                    year={fiscalYearFilter} filter={lotFilter} onChange={applyLotFilter} />
                }}
                step={{
                  label: "Étape", icon: ListFilter,
                  value: statusFilter.map(getContractStatusLabel).join(", "),
                  clear: () => toggleStatusFilter("all"),
                  render: () => <div className="multi-select-grid filter-step-grid">
                    {[{ id: "all" as const, label: "Toutes les étapes" }, ...STATUS_FILTER_OPTIONS].map(({ id, label }) => {
                      const active = id === "all" ? statusFilter.length === 0 : statusFilter.includes(id);
                      return <button key={id} className="filter-group-option" type="button" aria-pressed={active}
                        onClick={() => toggleStatusFilter(id)}>
                        {label}{active && <Check size={16} aria-hidden="true" />}
                      </button>;
                    })}
                  </div>
                }}
                contract={[
                  {
                    label: "Date", icon: CalendarDays,
                    value: dateFilterMode === "range" ? dateFilterStart + " – " + dateFilterEnd
                      : dateFilterMode === "day" && !isTodayFilterActive ? dateFilterDate.split("-").reverse().join("/")
                      : dateFilterMode !== "all" ? DATE_FILTER_OPTIONS.find(option => option.id === dateFilterMode)?.label : undefined,
                    clear: () => applyDateFilter("all"),
                    render: close => <>
                      <ContractDateFields key={dateFilterMode} mode={dateFilterMode} day={dateFilterDate}
                        start={dateFilterStart} end={dateFilterEnd}
                        onApply={(mode, start, end) => { applyDateFilter(mode, start, end); close(); }} />
                      {DATE_FILTER_OPTIONS.map(option => {
                        const active = option.id === "day" ? isTodayFilterActive : dateFilterMode === option.id;
                        return <button key={option.id} type="button" className="filter-group-option" aria-pressed={active}
                          onClick={() => { applyDateFilter(option.id); close(); }}>
                          {option.label}{active && <Check size={16} aria-hidden="true" />}
                        </button>;
                      })}
                    </>
                  },
                  multiFilter(Clock3, {
                    label: "Durée", options: DURATION_FILTER_OPTIONS, selectedValues: selectedDurations,
                    columns: 4, searchable: false,
                    onChange: values => { setSelectedDurations(values); setPage(1); }
                  })
                ]}
                assignment={[
                  multiFilter(Landmark, {
                    label: "Institution", options: linkedLocationFilters.institution.options, searchable: true,
                    selectedValues: linkedLocationFilters.institution.values, onChange: values => changeLocationFilter("institution", values)
                  }, linkedLocationFilters.institution.disabled),
                  multiFilter(MapIcon, {
                    label: "Département", options: linkedLocationFilters.department.options, columns: 2, fullWidthFirstOption: CENTRAL_OFFICE,
                    selectedValues: linkedLocationFilters.department.values, onChange: values => changeLocationFilter("department", values)
                  }, linkedLocationFilters.department.disabled),
                  multiFilter(MapPin, {
                    label: "Commune", options: linkedLocationFilters.commune.options, searchable: true,
                    selectedValues: linkedLocationFilters.commune.values, onChange: values => changeLocationFilter("commune", values)
                  }, linkedLocationFilters.commune.disabled),
                  {
                    label: "Fonction", icon: BriefcaseBusiness, disabled: !salaryGridData && !matchesPosition,
                    value: [...selectedPositions, ...personnelTypes].join(", "),
                    clear: () => { setSelectedPositions([]); setPersonnelTypes([]); setPage(1); },
                    render: () => <PositionOptions positions={{
                      label: "Fonction", options: positionFilters.positions, searchable: true,
                      getOptionSearchText: positionFilters.searchText,
                      selectedValues: selectedPositions, onChange: values => { setSelectedPositions(values); setPage(1); }
                    }} types={{
                      label: "Type de personnel", options: positionFilters.personnelTypes, allOptionsLabel: "Tous",
                      selectedValues: personnelTypes, onChange: values => { setPersonnelTypes(values); setPage(1); }
                    }} />
                  }
                ]}
              />
            )}
            {hasFilterChips && (
              <div className="contracts-active-filters" aria-label="Filtres actifs">
              {!showAdvancedFilters && extraChips.map(chip => (
                <button type="button" className="badge filter-pill" key={chip.label}
                  title={"Retirer le filtre · " + chip.label} onClick={() => changeExtra(chip.clear)}>
                  <span className="contract-filter-chip-text">{chip.label}</span>
                  <span className="material-symbols-rounded" aria-hidden="true">close</span>
                </button>
              ))}
              {!showAdvancedFilters && lotSummary && (
                <button type="button" className="badge filter-pill" title="Retirer le filtre par lot"
                  onClick={() => applyLotFilter([])}>
                  <span className="material-symbols-rounded lot-filter-icon" aria-hidden="true"
                    style={{ color: selectedLotIds?.length === 1 ? paletteColorForId(selectedLotIds[0]) : undefined }}>inventory_2</span>
                  <span className="contract-filter-chip-text">{lotSummary}</span>
                  <span className="material-symbols-rounded" aria-hidden="true">close</span>
                </button>
              )}
              {!showAdvancedFilters && folder.mode ? (
                <button
                  type="button"
                  className="badge filter-pill"
                  onClick={() => changeDossierFilter(allDossiers)}
                  title="Retirer le filtre dossier"
                >
                  <Folder size={16} aria-hidden="true" fill={activeDossier ? "currentColor" : "none"}
                    style={{ color: activeDossier && getDossierColor(activeDossier) }} />
                  <span className="contract-filter-chip-text">{folderSummary}</span>
                  <span className="material-symbols-rounded" aria-hidden="true">close</span>
                </button>
              ) : null}

              {tagFilterIds.map(id => (
                <button
                  key={id}
                  type="button"
                  className="badge filter-pill"
                  onClick={() => toggleTagFilter(id)}
                  title="Retirer le filtre Post-it"
                >
                  <StickyNote size={16} aria-hidden="true" />
                  {tags.find(t => t.id === id)?.name ?? "Sélection"}
                  <span className="material-symbols-rounded" aria-hidden="true">close</span>
                </button>
              ))}

              {!showAdvancedFilters && selectedAssignments.length > 0 ? (
                <button
                  type="button"
                  className="badge filter-pill"
                  onClick={() => { setSelectedAssignments([]); setPage(1); }}
                  title="Retirer le filtre affectation"
                >
                  <span className="material-symbols-rounded" style={{ fontSize: "16px" }}>corporate_fare</span>
                  Affectation: {selectedAssignments.length === 1 ? selectedAssignments[0] : `${selectedAssignments.length} sél.`}
                  <span className="material-symbols-rounded" style={{ fontSize: "16px", marginLeft: "4px" }}>close</span>
                </button>
              ) : null}

              {!showAdvancedFilters && selectedDepartments.length > 0 ? (
                <button
                  type="button"
                  className="badge filter-pill"
                  onClick={() => { setSelectedDepartments([]); setPage(1); }}
                  title="Retirer le filtre département"
                >
                  <span className="material-symbols-rounded" style={{ fontSize: "16px" }}>map</span>
                  Département: {selectedDepartments.length === 1 ? selectedDepartments[0] : `${selectedDepartments.length} sél.`}
                  <span className="material-symbols-rounded" style={{ fontSize: "16px", marginLeft: "4px" }}>close</span>
                </button>
              ) : null}

              {!showAdvancedFilters && selectedCommunes.length > 0 ? (
                <button
                  type="button"
                  className="badge filter-pill"
                  onClick={() => { setSelectedCommunes([]); setPage(1); }}
                  title="Retirer le filtre commune"
                >
                  <span className="material-symbols-rounded" style={{ fontSize: "16px" }}>location_on</span>
                  Commune: {selectedCommunes.length === 1 ? selectedCommunes[0] : `${selectedCommunes.length} sél.`}
                  <span className="material-symbols-rounded" style={{ fontSize: "16px", marginLeft: "4px" }}>close</span>
                </button>
              ) : null}

              {!showAdvancedFilters && selectedDurations.length > 0 ? (
                <button
                  type="button"
                  className="badge filter-pill"
                  onClick={() => { setSelectedDurations([]); setPage(1); }}
                  title="Retirer le filtre durée"
                >
                  <span className="material-symbols-rounded" style={{ fontSize: "16px" }}>schedule</span>
                  Durée: {selectedDurations.length <= 2 ? selectedDurations.join(", ") : `${selectedDurations.length} sél.`}
                  <span className="material-symbols-rounded" style={{ fontSize: "16px", marginLeft: "4px" }}>close</span>
                </button>
              ) : null}

              {!showAdvancedFilters && selectedPositions.length > 0 ? (
                <button
                  type="button"
                  className="badge filter-pill"
                  onClick={() => { setSelectedPositions([]); setPage(1); }}
                  title="Retirer le filtre poste"
                >
                  <span className="material-symbols-rounded" style={{ fontSize: "16px" }}>work</span>
                  <span className="contract-filter-chip-text">{selectedPositions.length === 1 ? selectedPositions[0] : `${selectedPositions.length} fonctions`}</span>
                  <span className="material-symbols-rounded" style={{ fontSize: "16px", marginLeft: "4px" }}>close</span>
                </button>
              ) : null}
              {!showAdvancedFilters && personnelTypes.length > 0 && (
                <button type="button" className="badge filter-pill" title="Retirer le filtre par type de personnel"
                  onClick={() => { setPersonnelTypes([]); setPage(1); }}>
                  <Users size={16} aria-hidden="true" />
                  <span className="contract-filter-chip-text">{personnelTypes.length === 1 ? personnelTypes[0] : `${personnelTypes.length} types de personnel`}</span>
                  <span className="material-symbols-rounded" aria-hidden="true">close</span>
                </button>
              )}
              </div>
            )}
          </>}
        </div>
        </div>
      </header>

      {actionError ? (
        <div className="app-toast app-toast-error" role="alert">
          <span className="material-symbols-rounded">error</span>
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} aria-label="Fermer"><span className="material-symbols-rounded">close</span></button>
        </div>
      ) : null}
      {actionMessage ? (
        <div className="app-toast app-toast-success" role="status">
          <span className="material-symbols-rounded">check_circle</span>
          <span>{actionMessage}</span>
          <button type="button" onClick={() => setActionMessage(null)} aria-label="Fermer"><span className="material-symbols-rounded">close</span></button>
        </div>
      ) : null}

        <div className="card" style={{ padding: "0", border: "none", background: "transparent", boxShadow: "none" }}>


          {/* Bulk actions bar removed from here and moved to bottom as floating overlay */}

          {selectionView && selectedContractsQuery.isError && !data ? (
            <div className="empty-state" role="alert">Impossible de charger tous les contrats sélectionnés.</div>
          ) : !selectionView && missingReference ? (
            <div className="empty-state" role="status">{missingReference}</div>
          ) : (selectionView ? pending : isLoading) && !data ? (
            <div className="empty-state">Chargement en cours…</div>
          ) : (
            <div className="contracts-list" aria-busy={pending} ref={setListInert}>
              {isMobile ? null : items.length === 0 ? (
                <>
                  <div className="contracts-header">
                    {can("contracts.import") ? (
                      <button type="button" className="contracts-import" aria-label="Importer" onClick={() => setImportOpen(true)}>
                        <span className="material-symbols-rounded icon">file_upload</span>
                        <span>Importer</span>
                      </button>
                    ) : null}
                    <button type="button" className="contracts-import" aria-label="Formulaire" title="Formulaire">
                      <span className="material-symbols-rounded icon">description</span>
                      <span>Formulaire</span>
                    </button>
                    {renderPrintHistoryButton()}
                  </div>
                </>
              ) : (
                <>
                  <div className="contracts-header">
                    <div className="contracts-selection-controls">
                      <label className="contracts-import">
                        <input
                          ref={selectPageCheckbox}
                          type="checkbox"
                          className="checkbox"
                          checked={pageSelected}
                          disabled={pending || verifyingSelection}
                          onChange={toggleSelectPage}
                        />
                        <span>Sélectionner cette page</span>
                      </label>
                      {canSelectResults && data && (
                        <button
                          type="button"
                          className="contracts-select-results"
                          aria-disabled={selectingResults}
                          aria-busy={selectingResults}
                          onClick={event => void selectAllResults(event.currentTarget)}
                        >
                          Sélectionner {formatContractTotal(data.total)}
                        </button>
                      )}
                    </div>
                    {can("contracts.import") ? (
                      <button
                        type="button"
                        className={`contracts-import ${fiscalYearIsPast ? "is-past-fiscal-year" : ""}`}
                        aria-label="Importer"
                        title={fiscalYearIsPast
                          ? `Importer dans l’année fiscale passée ${fiscalYear}`
                          : `Importer dans l’année fiscale ${fiscalYear}`}
                        onClick={() => setImportOpen(true)}
                      >
                        <span className="material-symbols-rounded icon">file_upload</span>
                        <span>Importer</span>
                        {fiscalYearIsPast ? (
                          <span className="material-symbols-rounded contracts-import-warning-icon">warning</span>
                        ) : null}
                      </button>
                    ) : null}
                    <button type="button" className="contracts-import" aria-label="Formulaire" title="Formulaire">
                      <span className="material-symbols-rounded icon">description</span>
                      <span>Formulaire</span>
                    </button>
                    {renderPrintHistoryButton()}
                  </div>
                </>
              )}
              {items.length > 0 && <ScrollToEdge />}
              <SelectionDisabled.Provider value={pending || verifyingSelection}>
                <ContractGroupRows key={workspaceId + "/" + userId + "/" + showingSelection}
                  data={data} params={queryParams} allMatches={allMatches} onPageChange={changePage}
                  empty={!pending && !isFetching && <div className="empty-state">Aucun contrat trouvé.</div>}>
                  {items.map(contract => <ContractListRow key={contract.id} contract={contract}
                    options={rowOptions} events={rowEvents} lot={listsByContract.get(contract.id)}
                    rowRef={contract.id === returnRow?.id ? rowRef : undefined}
                    edit={cardEdit.activeId === contract.id ? cardEdit : null}
                    checked={selectedIds.has(contract.id)} expanded={isExpanded(contract.id)}
                    pinned={pinnedContracts.ids.includes(contract.id)}
                    pages={pagesByContract.get(contract.id)} phoneSelected={phoneSelection.includes(contract.id)}
                    tagMenuOpen={contextMenu?.id === contract.id && menuView === "tags" && !isBulkTagContext}
                    cardMenuOpen={Boolean(cardMenu && contextMenu?.id === contract.id)}
                  />)}
                </ContractGroupRows>
              </SelectionDisabled.Provider>
              {!selectionView && !inverted && query.trim() && query.trim() === search.trim() && filteredData && !pending && !isError && (
                <div className="contracts-search-more">
                  <button
                    type="button"
                    aria-expanded={wider.expanded}
                    aria-disabled={wider.loading}
                    onClick={wider.loading ? undefined : wider.failed ? wider.retry : wider.toggle}
                  >
                    <span className="material-symbols-rounded" aria-hidden="true">
                      {wider.failed ? "refresh" : wider.expanded ? "expand_less" : "expand_more"}
                    </span>
                    {wider.failed ? "Réessayer la recherche élargie" : wider.loading ? "Recherche en cours…" :
                      wider.expanded ? "Revenir aux résultats filtrés" : "Voir plus de résultats"}
                  </button>
                  {wider.extraCount === 0 && <span role="status">Aucun résultat supplémentaire.</span>}
                </div>
              )}
            </div>
          )}
          {/* Keep the Post-it filter focused while the result list is inert. */}
              {contextMenu && (!isCardPopup || contextContract) && (!isMobile || contextMenu.id === "sort-trigger" || contextMenu.id === "tag-filter-trigger") && (
                <div
                  ref={node => {
                    contextMenuRef.current = node;
                    if (node) node.inert = pending && contextMenu.id !== "tag-filter-trigger";
                  }}
                  className={`context-menu contracts-context-menu${isCardPopup ? " contract-card-menu" : ""}`}
                  aria-label={contextMenu.id === "tag-filter-trigger" ? "Filtrer par Post-it"
                    : contextMenu.scope === "selection" ? `Actions sur ${selected.length} contrats sélectionnés` : "Actions du contrat"}
                  onKeyDown={event => {
                    if (event.key === "Escape") { event.preventDefault(); contextMenu.trigger?.focus({ preventScroll: true }); setContextMenu(null); return; }
                    if (event.key === "Tab") { setContextMenu(null); return; }
                    if ((event.target as HTMLElement).matches("input, textarea, select")) return;
                    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(menuButtonSelector));
                    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) && buttons.length) {
                      event.preventDefault();
                      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length;
                      buttons[next].focus();
                    }
                  }}
                  style={{ 
                    width: isActionList ? "272px" : menuView === "tags" ? "300px" : menuView === "status" && !contextMenu.scope ? "240px" : "310px",
                    animation: isCardPopup ? undefined : "menu-in 0.15s ease-out",
                    zIndex: 1300,
                    maxWidth: "calc(100vw - 16px)",
                    maxHeight: "calc(100dvh - 16px)",
                    overflowY: "auto"
                  }}
                  role="menu"
                >
                  {contextMenu.id === "tag-filter-trigger" ? (
                    <>
                      <div className="context-menu-header-main" style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)", background: "var(--panel-muted)" }}>
                        <div style={{ fontSize: "10px", textTransform: "uppercase", color: "var(--ink-muted)", fontWeight: 700, letterSpacing: "0.05em" }}>Filtrer par Post-it</div>
                      </div>
                      <div className="context-menu-scroll contract-tag-filter-options">
                        <button
                          className="context-menu-item"
                          onClick={() => applyTagFilters([])}
                          aria-pressed={!tagFilterIds.length}
                        >
                          <StickyNote size={17} aria-hidden="true" />
                          Tous les Post-it
                          {!tagFilterIds.length && <Check size={16} aria-hidden="true" />}
                        </button>
                        {tags.map((tag) => (
                          <button
                            key={tag.id}
                            className="context-menu-item"
                            onClick={() => toggleTagFilter(tag.id)}
                            aria-pressed={tagFilterIds.includes(tag.id)}
                          >
                            <TagBadge tag={tag} />
                            {tagFilterIds.includes(tag.id) && <Check size={16} aria-hidden="true" />}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : contextMenu.id === "sort-trigger" ? (
                    <>
                      <div className="context-menu-header-main" style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)", background: "var(--panel-muted)" }}>
                        <div style={{ fontSize: "10px", textTransform: "uppercase", color: "var(--ink-muted)", fontWeight: 700, letterSpacing: "0.05em" }}>Trier par</div>
                      </div>
                      <div className="context-menu-scroll" style={{ padding: "4px" }}>
                        {[
                          { id: "createdAt_desc", label: "Plus récents", icon: "calendar_today" },
                          { id: "createdAt_asc", label: "Plus anciens", icon: "history" },
                          { id: "modifiedAt_desc", label: "Dernières modifications", icon: "edit_calendar" },
                          { id: "name_asc", label: "Nom A → Z", icon: "sort_by_alpha" },
                          { id: "name_desc", label: "Nom Z → A", icon: "sort_by_alpha" },
                          { id: "nif_asc", label: "NIF croissant", icon: "pin" },
                          { id: "nif_desc", label: "NIF décroissant", icon: "pin" }
                        ].map((s) => (
                          <button
                            key={s.id}
                            className="context-menu-item"
                            onClick={() => { setSort(s.id as ContractSort); setContextMenu(null); setPage(1); }}
                            style={{ color: sort === s.id ? "var(--accent)" : "inherit", fontWeight: sort === s.id ? 600 : 400 }}
                          >
                            <span className="material-symbols-rounded" style={{ fontSize: "18px" }}>{s.icon}</span>
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : menuView === "tags" ? (
                    <>
                      <div className="context-menu-header-main contract-tag-menu-header">
                        <div>
                          <span>{isBulkTagContext ? "Post-it de la sélection" : "Post-it du contrat"}</span>
                          <strong>
                            {isBulkTagContext
                              ? `${selected.length} contrat${selected.length === 1 ? " sélectionné" : "s sélectionnés"}`
                              : contextContract
                              ? `${contextContract.firstName} ${contextContract.lastName}`
                              : "Contrat"}
                          </strong>
                        </div>
                        <button
                          className="icon-btn"
                          type="button"
                          onClick={() => {
                            setContextMenu(null);
                            setTagSearch("");
                          }}
                          aria-label="Fermer le menu des Post-it"
                        >
                          <span className="material-symbols-rounded">close</span>
                        </button>
                      </div>

                      {!tagSelectionIncomplete && assignedTags.length > 0 ? (
                        <div className="contract-tag-menu-assigned">
                          <span>Déjà attribués</span>
                          <div>
                            {assignedTags.map((tag) => (
                              <TagBadge key={tag.id} tag={tag} disabled={tagActionsDisabled}
                                onRemove={isBulkTagContext ? () => void handleChangeTag(tag, "remove") : undefined} />
                            ))}
                          </div>
                        </div>
                      ) : null}

                      <form
                        className="contract-tag-menu-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void handleCreateAndAssignTag();
                        }}
                      >
                        <span className="material-symbols-rounded">search</span>
                        <input
                          autoFocus
                          type="text"
                          value={tagSearch}
                          maxLength={POST_IT_MAX_LENGTH}
                          onChange={(event) => {
                            setTagSearch(event.target.value);
                            setActionError(null);
                          }}
                          placeholder="Rechercher ou créer un Post-it…"
                          aria-label="Rechercher ou créer un Post-it"
                        />
                        {tagSearch ? (
                          <button
                            type="button"
                            onClick={() => setTagSearch("")}
                            aria-label="Effacer la recherche"
                          >
                            <span className="material-symbols-rounded">close</span>
                          </button>
                        ) : null}
                      </form>

                      <div className="context-menu-scroll contract-tag-menu-options">
                        {tagSelectionIncomplete ? (
                          <div className="context-menu-empty" role="status">
                            {selectedContractsQuery.isFetching ? "Chargement des Post-it…" : "Impossible de charger tous les contrats sélectionnés."}
                          </div>
                        ) : contextTagOptions.map((tag) => (
                          <button
                            key={tag.id}
                            type="button"
                            className="context-menu-item search-options-enter"
                            disabled={tagActionsDisabled}
                            aria-label={`Ajouter ${tag.name}`}
                            onClick={() => {
                              void handleChangeTag(tag, "add");
                            }}
                          >
                            <TagBadge tag={tag} />
                            <span className="material-symbols-rounded contract-tag-add-icon" aria-hidden="true">
                              add
                            </span>
                          </button>
                        ))}

                        {tagSelectionIncomplete ? null : normalizedTagSearch && !exactContextTag ? (
                          <button
                            type="button"
                            className="context-menu-item contract-tag-create"
                            disabled={tagActionsDisabled}
                            onClick={() => void handleCreateAndAssignTag()}
                          >
                            {createTag.isPending || changeTag.isPending
                              ? <span className="material-symbols-rounded" aria-hidden="true">progress_activity</span>
                              : <StickyNote size={17} aria-hidden="true" />}
                            Créer et ajouter « {tagSearch.trim()} »
                          </button>
                        ) : contextTagOptions.length === 0 && assignedTags.length === 0 ? (
                          <div className="context-menu-empty">
                            {tags.length === 0
                              ? "Saisissez un nom pour créer le premier Post-it."
                              : "Tous les Post-it disponibles sont déjà attribués."}
                          </div>
                        ) : null}
                      </div>
                    </>
                  ) : menuView === "status" ? (
                    <>
                      <div className="context-menu-header-main" style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)", background: "var(--panel-muted)" }}>
                        <div style={{ fontSize: "10px", textTransform: "uppercase", color: "var(--ink-muted)", fontWeight: 700, letterSpacing: "0.05em" }}>Changer l’étape</div>
                      </div>
                      <div className="context-menu-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "2px", padding: "4px" }}>
                        {STATUS_MENU_OPTIONS.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            className="context-menu-item"
                            style={{ padding: "6px 8px", fontSize: "12px", borderRadius: "4px", gap: "6px" }}
                            onClick={() => {
                              void handleChangeStatus(contextTargetIds, st.id as ContractStatus);
                              setContextMenu(null);
                            }}
                          >
                            <div style={{ width: "4px", height: "4px", borderRadius: "50%", background: "var(--accent)" }} />
                            {st.label}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : menuView === "main" ? (
                    contextContract && <ContractActionsMenu
                      label={`${contextContract.firstName} ${contextContract.lastName}`.trim() || "1 contrat"}
                      selectionCount={contextMenu.scope === "selection" ? selected.length : 0}
                      can={can}
                      expanded={isExpanded(contextContract.id)}
                      onClose={() => { contextMenu.trigger?.focus({ preventScroll: true }); setContextMenu(null); }}
                      onView={() => { setContextMenu(null); openResult(contextContract.id); }}
                      onDetails={() => { toggleExpanded(contextContract.id); setContextMenu(null); }}
                      onChangeLot={cardMenu === "accessible" && contextLot && !contextLot.sealedAt && !lotUnavailable
                        ? () => { setContextMenu(null); assignLot(contextContract.id); } : undefined}
                      onChangeDossier={cardMenu === "accessible" && contextContract.dossierId
                        ? () => openDossierPicker([contextContract.id]) : undefined}
                      alertsLabel={alertsMenuLabel(contractAlertCount(contextContract))}
                      onAlerts={can("contracts.edit") || contractAlertCount(contextContract)
                        ? () => { setAlertsContract(contextContract); setContextMenu(null); } : undefined}
                      onPhone={cardMenu ? () => {
                        contextMenu.trigger?.focus({ preventScroll: true });
                        setContextMenu(null);
                        setPhoneContract(contextContract);
                      } : undefined}
                      onLetter={!contextMenu.trigger ? () => { handleAssignmentLetter(contextContract); setContextMenu(null); } : undefined}
                      deleteDisabled={deleteContracts.isPending || selectingResults}
                      onDelete={() => void handleDeleteContracts([contextContract.id])}
                    />
                  ) : (
                    <>
                      <div className="context-menu-header-main" style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)", background: "var(--panel-muted)" }}>
                        <div style={{ fontSize: "10px", textTransform: "uppercase", color: "var(--ink-muted)", fontWeight: 700 }}>Export Excel</div>
                      </div>

                      <div style={{ padding: "12px", display: "grid", gap: "12px" }}>
                        <label
                          className="switch"
                          title="Ajouter les articles et prépositions dans le fichier Excel selon les règles configurées"
                          style={{ justifyContent: "space-between", gap: "10px" }}
                        >
                          <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--text-muted)" }}>
                            Prépositions
                          </span>
                          <div style={{ display: "inline-flex", alignItems: "center" }}>
                            <input
                              type="checkbox"
                              checked={exportWithPrepositions}
                              onChange={(event) => setExportWithPrepositions(event.target.checked)}
                            />
                            <span className="switch-slider" />
                          </div>
                        </label>

                        <button
                          className="btn btn-secondary"
                          type="button"
                          style={{ width: "100%", justifyContent: "center" }}
                          onClick={() => {
                            setContextMenu(null);
                            void handleCopyExcelData();
                          }}
                        >
                          Copier pour Excel
                        </button>

                        <button
                          className="btn btn-primary"
                          type="button"
                          style={{ width: "100%", justifyContent: "center" }}
                          onClick={() => {
                            setContextMenu(null);
                            void handleExportExcel();
                          }}
                        >
                          Exporter
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
          {pagination && (!isMobile || canPaginate || pagination.page > 1) ? (
            <Pagination {...pagination} />
          ) : null}
        </div>
      {!isMobile && <>
      {dossierPickerIds && <DossierPicker workspaceId={workspaceId} contractIds={dossierPickerIds}
        onClose={() => setDossierPickerIds(null)}
        onAssigned={id => {
          setDossierPickerIds(null);
          setActionMessage(id ? "Affectation enregistrée." : "Retrait effectué.");
        }} />}
      {listAssignmentIds && <ListAssignmentDialog contractIds={listAssignmentIds}
        onClose={() => setListAssignmentIds(null)} />}
      {paused && <div className="selection-actions-shell selection-actions-compact selection-resume active no-print">
        <button type="button" className="selection-resume-button" onClick={resumeSelection}>
          <Undo2 size={15} aria-hidden="true" />
          {paused.ids.length === 1 ? "Reprendre le contrat" : `Reprendre les ${paused.ids.length} contrats`}
        </button>
        <button type="button" className="icon-btn" onClick={() => setSelected([])}
          title="Oublier la sélection" aria-label="Oublier la sélection"><X size={15} /></button>
      </div>}
      {/* Floating Selection Actions Bar */}
      <div className={`selection-actions-shell selection-actions-compact ${hasSelection ? "active" : ""}`}>
            <div className="selection-actions-head">
              <div className="selection-counter-pill">
                <div role="status" aria-live="polite">
                  <button className="helper-text selection-counter-toggle" type="button"
                    aria-pressed={showingSelection} onClick={toggleSelectionView}>
                    {selected.length} sélectionné{selected.length > 1 ? "s" : ""}
                    {outsideCount > 0 && <span className="selection-outside-count"> {outsideCount} hors filtre</span>}
                  </button>
                </div>
                {hasSelection && !isMobile && can("contracts.print") && (
                  <button
                    className="icon-btn selection-print-contracts-button"
                    type="button"
                    title="Imprimer la sélection"
                    aria-label="Imprimer la sélection"
                    onClick={() => { setContextMenu(null); void handlePrint(selected); }}
                  >
                    <span className="material-symbols-rounded" aria-hidden="true">print</span>
                  </button>
                )}
                {hasSelection && can("contracts.print") && (
                  <button
                    className="icon-btn selection-print-list-button"
                    type="button"
                    onClick={handlePrintSelectedList}
                    title="Imprimer la liste des contrats sélectionnés"
                    aria-label="Imprimer la liste des contrats sélectionnés"
                  >
                    <span className="material-symbols-rounded" aria-hidden="true">format_list_bulleted</span>
                  </button>
                )}
              </div>
              <button
                className="icon-btn selection-clear-button"
                type="button"
                onClick={() => { setSelected([]); setContextMenu(null); }}
                title="Tout désélectionner"
                aria-label="Tout désélectionner"
              >
                <span className="material-symbols-rounded" aria-hidden="true">close</span>
              </button>
            </div>
            <div className="selection-actions-row">
              <div className="selection-actions-scroll">
                {can("contracts.edit") && <button className="btn btn-outline selection-bar-button" type="button" aria-haspopup="dialog"
                  aria-label="Feuille de route de la sélection" onClick={() => openSharedRoadmap(selected)}>
                  <Camera size={17} />Feuille de route
                </button>}
                {can("contracts.edit") && <button className="btn btn-outline selection-bar-button" type="button" aria-label="Attribuer la sélection à un lot" aria-haspopup="dialog" onClick={() => { setContextMenu(null); setListAssignmentIds(selected); }}>
                  <span className="material-symbols-rounded" aria-hidden="true">inventory_2</span>Lots
                </button>}
                {can("dossiers.manage") && <button className="btn btn-outline selection-bar-button" type="button" aria-label="Changer le dossier de la sélection" aria-haspopup="dialog" onClick={() => openDossierPicker(selected)}>
                  <span className="material-symbols-rounded" aria-hidden="true">folder_open</span>Dossier<span className="material-symbols-rounded selection-bar-chevron" aria-hidden="true">expand_more</span>
                </button>}
                {can("contracts.change_status") && <button className="btn btn-outline selection-bar-button" type="button" aria-label="Changer l’étape de la sélection" aria-haspopup="menu" aria-expanded={contextMenu?.id === "selection-actions" && menuView === "status"} onClick={event => toggleContextMenu(event, "selection-actions", "status")}>
                  <span className="material-symbols-rounded" aria-hidden="true">rule</span>Étape<span className="material-symbols-rounded selection-bar-chevron" aria-hidden="true">expand_more</span>
                </button>}
                {can("contracts.edit") && <button className="btn btn-outline selection-bar-button" type="button" aria-label="Gérer les Post-it de la sélection" aria-haspopup="menu" aria-expanded={contextMenu?.id === "selection-actions" && menuView === "tags"} onClick={event => toggleContextMenu(event, "selection-actions", "tags")}>
                  <StickyNote size={17} aria-hidden="true" />Post-it<span className="material-symbols-rounded selection-bar-chevron" aria-hidden="true">expand_more</span>
                </button>}
                {can("contracts.edit") && <form className="selection-bar-duration" onSubmit={event => { event.preventDefault(); void handleApplyBulkDuration(); }}>
                  <input className="input" aria-label="Durée de la sélection en mois" type="number" min="1" max="12" required placeholder="—" value={bulkDuration} onChange={event => setBulkDuration(event.target.value ? Number(event.target.value) : "")} />
                  <span>mois</span>
                  <button className="icon-btn" type="submit" title="Appliquer la durée" aria-label="Appliquer la durée" disabled={!bulkDuration || changeContractsDuration.isPending}><span className="material-symbols-rounded" aria-hidden="true">check</span></button>
                </form>}
                {can("contracts.edit") && (
                  <form className="selection-bar-comment" onSubmit={event => { event.preventDefault(); void handleAppendComment(); }}>
                    <input className="input" type="text" placeholder="Commentaire" aria-label="Commentaire"
                      value={bulkComment} onChange={event => setBulkComment(event.target.value)} disabled={appendComments.isPending} />
                    <button className="icon-btn" type="submit" title="Ajouter le commentaire à la sélection"
                      aria-label="Ajouter le commentaire à la sélection" disabled={!bulkComment.trim() || appendComments.isPending}>
                      <span className="material-symbols-rounded" aria-hidden="true">check</span>
                    </button>
                  </form>
                )}
                {can("contracts.export") && <button className="btn btn-outline selection-bar-button" type="button" aria-label="Exporter la sélection" aria-haspopup="menu" aria-expanded={contextMenu?.id === "selection-actions" && menuView === "export"} onClick={event => toggleContextMenu(event, "selection-actions", "export")}>
                  <span className="material-symbols-rounded" aria-hidden="true">download</span>Export<span className="material-symbols-rounded selection-bar-chevron" aria-hidden="true">expand_more</span>
                </button>}
              </div>
              {hasSelection && can("contracts.delete") && (
                <button
                  className="btn btn-outline selection-bar-button selection-delete-button"
                  type="button"
                  title="Supprimer la sélection"
                  aria-label="Supprimer la sélection"
                  disabled={deleteContracts.isPending || selectingResults}
                  onClick={() => void handleDeleteContracts(selected)}
                >
                  <span className="material-symbols-rounded" aria-hidden="true">delete</span>
                </button>
              )}
            </div>
          </div>

      {attachmentContract && <PersonAttachmentsDialog person={attachmentContract} onClose={() => setAttachmentContract(null)} />}
      {phoneContract && can("contracts.edit") && <ContractPhoneDialog contract={phoneContract} onClose={() => setPhoneContract(null)} />}
      {alertsContract && <SavedContractAlertsDialog contract={alertsContract} readOnly={!can("contracts.edit")} onClose={() => setAlertsContract(null)} />}
      {activeCommentContract && <ContractCommentModal
        key={activeCommentContract.id}
        contractLabel={`${activeCommentContract.firstName} ${activeCommentContract.lastName}`}
        sessionKey={`ContractsListPage.commentEditor.${activeCommentContract.id}.`}
        value={activeCommentContract.commentaire}
        history={activeCommentContract.auditHistory}
        isSaving={updateContractComment.isPending}
        onClose={() => setCommentOpen(null)}
        onSave={commentaire => updateContractComment.mutateAsync({ expected: activeCommentContract, commentaire })}
      />}
      <ContractsImportModal
        isOpen={importOpen}
        workspaceId={workspaceId}
        currentUserId={userId}
        currentUserName={user?.name ?? "Utilisateur connecté"}
        dossiers={dossiers}
        appUsers={appUsers}
        existingContracts={items}
        onClose={() => setImportOpen(false)}
        onImported={(count) => {
          setActionError(null);
          setActionMessage(`${count} contrat(s) importé(s).`);
          setPage(1);
        }}
      />
      </>}
    </div>
  );
}

function supportsBadgeDoubleClick(isMobile: boolean) {
  return !isMobile && window.matchMedia("(pointer: fine) and (hover: hover)").matches;
}

type RowEvents = {
  navigate: ReturnType<typeof useNavigate>;
  handleContextMenu: (event: React.MouseEvent<HTMLDivElement>, id: string) => void;
  toggleContextMenu: (event: React.MouseEvent<HTMLButtonElement>, id: string, view: ContractMenuView | "card") => void;
  toggleSelection: (id: string) => void;
  openResult: (id: string, edit: boolean) => void;
  handlePrint: (ids: string[]) => void;
  startEdit: ReturnType<typeof useContractCardEdit>["start"];
  setAttachmentContract: (contract: Contract) => void;
  setCommentOpen: (id: string) => void;
  retryContractSync: () => Promise<void>;
  applyTagFilter: (id: string) => void;
  applyLotFilter: (filter: LotFilter) => void;
  assignLot: (id: string) => void;
  openDossierPicker: (ids: string[]) => void;
  changeDossierFilter: (filter: DossierFilter) => void;
  removeTag: (tag: Tag, id: string) => void;
  togglePin: (id: string) => void;
  togglePhone: (id: string) => void;
  roadmap: (id: string, name: string) => void;
};

type RowOptions = {
  isMobile: boolean;
  spelling: ReturnType<typeof useCardSpelling>;
  salaryGridData: ReturnType<typeof useSalaryGrid>["data"];
  ministerRegistry: ReturnType<typeof useMinisters>["registry"];
  restrictions: ReturnType<typeof useRestrictions>["byNif"];
  stepInFooter: boolean;
  currentFiscalYear: string;
  fiscalYearFilter: string;
  userMap: Record<string, string>;
  privateTasksByNif: ReturnType<typeof indexTasksByContractNif>;
  folder: DossierFilter;
  dossiersById: Map<string, Dossier>;
  lotUnavailable: boolean;
  selectingPages: boolean;
  pendingBadgeClick: React.MutableRefObject<number | undefined>;
  pendingSync: ReturnType<typeof getPendingOutbox>;
  syncOnline: boolean;
  pinning: boolean;
  tagsDisabled: boolean;
};

// While a search is pending only the checkboxes need to render again.
const SelectionDisabled = createContext(false);
function ContractCheckbox({ contract, checked, onChange }: {
  contract: Contract;
  checked: boolean;
  onChange: () => void;
}) {
  const disabled = useContext(SelectionDisabled);
  return <input type="checkbox" className="checkbox" checked={checked} disabled={disabled}
    onChange={onChange} aria-label={`Sélectionner ${contract.firstName} ${contract.lastName}`} />;
}

const ContractListRow = memo(function ContractListRow({
  contract, options, events, edit, lot, rowRef, checked, expanded, pinned, pages = [], phoneSelected, tagMenuOpen, cardMenuOpen
}: {
  contract: Contract;
  options: RowOptions;
  events: React.MutableRefObject<RowEvents>;
  edit: ReturnType<typeof useContractCardEdit> | null;
  lot?: ContractList;
  rowRef?: React.RefObject<HTMLDivElement>;
  checked: boolean;
  expanded: boolean;
  pinned: boolean;
  pages?: RoadmapPage[];
  phoneSelected: boolean;
  tagMenuOpen: boolean;
  cardMenuOpen: boolean;
}) {
  const { can } = useAuth();
  const {
    isMobile, spelling, salaryGridData, ministerRegistry, restrictions, stepInFooter,
    currentFiscalYear, fiscalYearFilter, userMap, privateTasksByNif, folder, dossiersById, lotUnavailable,
    selectingPages, pendingBadgeClick, pendingSync, syncOnline, pinning, tagsDisabled
  } = options;

  // Wait for the second click only when a mouse can change this assignment.
  function badgeActions(open: () => void, change?: () => void) {
    const canDoubleClick = () => change && supportsBadgeDoubleClick(isMobile);
    return {
      onClick(event: React.MouseEvent<HTMLButtonElement>) {
        window.clearTimeout(pendingBadgeClick.current);
        if (!event.detail || !canDoubleClick()) open();
        else if (event.detail === 1) pendingBadgeClick.current = window.setTimeout(open, 350);
      },
      onDoubleClick() {
        window.clearTimeout(pendingBadgeClick.current);
        if (canDoubleClick()) change?.();
      }
    };
  }

  function getDossierLabel(dossierId: string | null | undefined) {
    if (!dossierId) return "Sans dossier";
    const dossier = dossiersById.get(dossierId);
    if (!dossier) {
      return "Dossier introuvable";
    }
    const tags: string[] = [];
    if (dossier.isEphemeral) {
      tags.push("Éphémère");
    }
    if (dossier.priority === "urgence") {
      tags.push("Urgence");
    }
    return [dossierTrail(dossiersById, dossierId).map(item => item.name).join(" / "), ...tags].join(" · ");
  }

  function roadmapControl() {
    const { id } = contract;
    const name = (contract.firstName + " " + contract.lastName).trim();
    if (selectingPages) return <label className="check-hit">
      <input type="checkbox" className="checkbox" aria-label={"Sélectionner " + name}
        checked={phoneSelected} onChange={() => events.current.togglePhone(id)} />
    </label>;
    const showCamera = isMobile && can("contracts.edit");
    if (!showCamera && !pages.length) return null;
    return <RoadmapButton name={name} pages={pages} canAdd={showCamera}
      onClick={() => events.current.roadmap(id, name)} />;
  }

  const lotName = lot && listName(lot);
  if (isMobile) return <MobileContract contract={contract} spelling={spelling} roadmap={roadmapControl()} list={{
    grid: salaryGridData, ministers: ministerRegistry, restrictions,
    creator: contract.createdBy ? userMap[contract.createdBy] : undefined,
    year: fiscalYearFilter, lot: lotName,
    dossier: contract.dossierId ? getDossierLabel(contract.dossierId) : undefined,
    onDossier: () => {
      if (contract.dossierId) events.current.changeDossierFilter(folder.ids.length === 1 && folder.ids[0] === contract.dossierId
        ? allDossiers : { mode: "with", ids: [contract.dossierId] });
    },
    onLot: () => { if (lot) events.current.applyLotFilter([lot.id]); },
    onTag: id => events.current.applyTagFilter(id)
  }} />;
  const canChangeLot = lot && !lot.sealedAt && !lotUnavailable && can("contracts.edit");
  const hasComment = Boolean(contract.commentaire?.trim());
  const contractNif =
    contract.nif?.trim() || contract.applicantId?.trim() || "";
  const linkedTasks = contractNif
    ? privateTasksByNif.get(normalizeContractNif(contractNif)) ?? []
    : [];
  return (
    <div
      ref={rowRef}
      className={`contracts-row ${expanded ? "expanded" : ""}`}
      onContextMenu={(event) => events.current.handleContextMenu(event, contract.id)}
    >
      <ContractCardSummary
        contract={contract}
        spelling={spelling}
        grid={salaryGridData}
        restrictions={restrictions}
        ministerRegistry={ministerRegistry}
        stepInFooter={stepInFooter}
        list={{
          currentFiscalYear,
          edit,
          canEdit: can("contracts.edit") && !lot?.sealedAt,
          onEditField: event => events.current.startEdit(event, contract),
          statusDisabled: contract.status === "liste" || !can("contracts.change_status"),
          onStatusClick: event => events.current.toggleContextMenu(event, contract.id, "status"),
          tagsDisabled,
          onFilterTag: id => events.current.applyTagFilter(id),
          onRemoveTag: can("contracts.edit")
            ? tag => events.current.removeTag(tag, contract.id)
            : undefined,
          selection: (
            <div className="contracts-cell" onClick={(e) => e.stopPropagation()}>
              <label className="check-hit">
                <ContractCheckbox contract={contract} checked={checked}
                  onChange={() => events.current.toggleSelection(contract.id)} />
              </label>
            </div>
          ),
          badges: step => <>
            <button
              type="button"
              className={`contract-pin-button ${pinned ? "is-pinned" : ""}`}
              aria-label={`${pinned ? "Désépingler" : "Épingler"} le contrat de ${contract.firstName} ${contract.lastName}`}
              aria-pressed={pinned}
              disabled={pinning}
              onClick={(event) => {
                event.stopPropagation();
                events.current.togglePin(contract.id);
              }}
            >
              <Pin size={16} aria-hidden="true" />
            </button>
            <ContractSyncIndicator contract={contract} pending={pendingSync} online={syncOnline}
              cloudEnabled={(import.meta.env.VITE_DATA_PROVIDER ?? "local") === "supabase"}
              showTooltip={false} onRetry={() => events.current.retryContractSync()} />
            {step}
            {roadmapControl()}
            {contract.dossierId ? (
              <button
                type="button"
                className={`badge dossier-badge assigned ${folder.ids.includes(contract.dossierId) ? "active" : ""}`}
                aria-label="Filtrer par dossier"
                {...badgeActions(() => {
                  if (!contract.dossierId) return;
                  events.current.changeDossierFilter(folder.ids.length === 1 && folder.ids[0] === contract.dossierId
                    ? allDossiers : { mode: "with", ids: [contract.dossierId] });
                }, can("dossiers.manage") ? () => events.current.openDossierPicker([contract.id]) : undefined)}
              >
                <Folder size={15} aria-hidden="true" fill="currentColor"
                  style={{ color: dossiersById.has(contract.dossierId) ? getDossierColor(dossiersById.get(contract.dossierId)!) : undefined }} />
                {getDossierLabel(contract.dossierId)}
              </button>
            ) : (
              <button
                type="button"
                className="badge dossier-badge"
                aria-label={can("dossiers.manage") ? "Ajouter au dossier" : "Sans dossier"}
                aria-haspopup="dialog"
                onClick={event => { event.stopPropagation(); events.current.openDossierPicker([contract.id]); }}
                disabled={!can("dossiers.manage")}
              >
                <FolderPlus size={15} aria-hidden="true" />
                Dossier
              </button>
            )}

            {lot ? (
              <span className={`badge list-contract-badge contract-lot ${lot.sealedAt ? "list-sealed" : ""}`}>
                <button type="button" aria-label={`Ouvrir le lot ${lotName}${lot.sealedAt ? " (scellé)" : ""}`}
                  onClick={() => events.current.navigate(`/app/listes?liste=${lot.id}`)}>
                  <span className="material-symbols-rounded" aria-hidden="true"
                    style={{ color: lot.sealedAt ? undefined : paletteColorForId(lot.id) }}>{lot.sealedAt ? "lock" : "inventory_2"}</span>
                </button>
                <button type="button" className="lot-filter" aria-label={`Filtrer par lot ${lotName}`}
                  {...badgeActions(() => events.current.applyLotFilter([lot.id]), canChangeLot ? () => events.current.assignLot(contract.id) : undefined)}>
                  {lotName}
                </button>
              </span>
            ) : can("contracts.edit") && (
              <button type="button" className="badge list-contract-badge" aria-haspopup="dialog"
                disabled={lotUnavailable} onClick={() => events.current.assignLot(contract.id)}>
                <ListPlus size={16} aria-hidden="true" />Lot
              </button>
            )}
          </>,
          actions: (
            <div className="icon-actions">
              <PersonAttachmentsButton person={contract} showTooltip={false} onClick={() => events.current.setAttachmentContract(contract)} />
              {can("contracts.edit") && (
                <button
                  type="button"
                  className="icon-btn contract-tag-add"
                  onClick={event => events.current.toggleContextMenu(event, contract.id, "tags")}
                  aria-label={`Ajouter un Post-it au contrat de ${contract.firstName} ${contract.lastName}`}
                  aria-haspopup="menu"
                  aria-expanded={tagMenuOpen}
                >
                  <StickyNote size={16} aria-hidden="true" />
                </button>
              )}
              {can("contracts.edit") ? (
                <button
                  className={`icon-btn comment-trigger ${hasComment ? "has-comment" : ""}`}
                  onClick={() => events.current.setCommentOpen(contract.id)}
                  aria-label={hasComment ? "Voir ou modifier le commentaire" : "Ajouter un commentaire"}
                >
                  <MessageSquare size={16} aria-hidden="true" />
                </button>
              ) : null}
              <ContractTaskIndicator
                tasks={linkedTasks}
                onOpenTasks={() => events.current.navigate("/app/taches")}
              />
              {can("contracts.edit") ? (
                <button
                  className="icon-btn"
                  onClick={() => events.current.openResult(contract.id, true)}
                  aria-label="Modifier le contrat"
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
              ) : null}
              {!isMobile && can("contracts.print") ? (
                <button
                  className="icon-btn primary"
                  onClick={() => events.current.handlePrint([contract.id])}
                  aria-label="Imprimer le contrat"
                >
                  <Printer size={16} aria-hidden="true" />
                </button>
              ) : null}
              <button
                type="button"
                className="icon-btn contract-more"
                onClick={event => events.current.toggleContextMenu(event, contract.id, "card")}
                aria-label="Actions autorisées"
                aria-haspopup="menu"
                aria-expanded={cardMenuOpen}
              >
                <EllipsisVertical size={16} aria-hidden="true" />
              </button>
            </div>
          )
        }}
      >
        {expanded && <ContractCardDetails
          contract={contract} edit={edit} userMap={userMap} getDossierLabel={getDossierLabel}
        />}
      </ContractCardSummary>
    </div>
  );
});
