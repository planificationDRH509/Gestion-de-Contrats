import { fetchSupabaseFunction, isSupabaseRestricted } from "../../data/supabase/serviceRestriction";
import { contractAlertCount } from "../../lib/contractDocumentAlerts";
import { ContractAlertsDialog, alertsMenuLabel } from "./ContractAlertsDialog";
import { SpreadsheetRowMenu } from "./SpreadsheetRowMenu";
import { useContractFormDraft } from "./useContractFormDraft";
import { RestrictionWarning } from "../restrictions/RestrictionRegistry";
import { NifPrefixWarning } from "./NifPrefixWarning";
import { nifPrefixWarning } from "./contractImport";
import { EditorMandateAlert } from "./ContractMandateAlert";
import { useSalaryGrid } from "../salary-grid/salaryGridApi";
import { approvedSalaries, genderedTitle, gridPositions, salaryOutsideGrid } from "../salary-grid/salaryGrid";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useForm, Watch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useSpreadsheetSidebar } from "../../app/layouts/useSpreadsheetSidebar";
import { contractFormSchema, ContractFormSchema } from "./contractSchema";
import { useApplicantUpsert, useContractsList, useCreateContract, useNifLookupQuery, useUpdateContract } from "./contractsApi";
import {
  clearUnsavedDraft,
  contractFormDraftKey,
  loadUnsavedDraft,
  loadDraftValue
} from "./contractUnsavedDrafts";
import { useAuth } from "../auth/auth";
import { numberToFrenchWords } from "../../lib/numberToFrenchWords";
import { parseMoney, formatFirstName, formatLastName } from "../../lib/format";
import { formatNifInputElement, prepareNifDigitOverwrite } from "../../lib/nifInput";
import { saveDraftContract } from "./contractDraft";
import { useFiscalYear } from "../settings/settingsApi";
import { useDossiersList } from "../dossiers/dossiersApi";
import { DossierForm } from "../dossiers/DossierForm";
import { DossierSelectOptions } from "../dossiers/DossierSelectOptions";
import type { Contract } from "../../data/types";
import { ExistingContractActions } from "./ExistingContractActions";
import { existingContractUpdate, existingContractValues } from "./existingContractEdit";
import { ContractDossierBanner } from "./ContractDossierBanner";
import { AutocompleteField, type AutocompleteItem } from "../../app/ui/AutocompleteField";

import {
  useAddresses,
  useInstitutions
} from "../settings/suggestionsApi";
import {
  formatInstitutionLocation,
  getLastChoice,
  getInstitutionAddressRankingBoost,
  saveLastChoice,
  learnSuggestions,
} from "../../data/local/suggestionsDb";
import { ContractsSpreadsheetView, type SpreadsheetZoomMode } from "./ContractsSpreadsheetView";
import { TagSelector } from "./TagSelector";
import { Tag, useAssignTagToContract, useRemoveTagFromContract } from "./tagsApi";
import {
  buildPositionSalaryItems,
  findFeaturedPositionSalaryItem,
} from "./positionSalarySuggestions";
import { isPastFiscalYear } from "../../lib/contractDateFilters";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";

const CONTRACT_PAGE_SIZE_OPTIONS = [25, 50, 100, 150, 250, 500] as const;
const SHEET_ZOOM_OPTIONS = [50, 75, 90, 100, 125, 150, 175, 200] as const;
const SHEET_ZOOM_MODE_STORAGE_KEY = "new_contract_sheet_zoom_mode_v2";

function readStoredPageSize(key: string, fallback = 25) {
  const value = Number(localStorage.getItem(key));
  return CONTRACT_PAGE_SIZE_OPTIONS.includes(value as any) ? value : fallback;
}

export function ContractNewPage() {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const preselectedDossierId = searchParams.get("dossierId") ?? "";
  const draftKey = contractFormDraftKey("new", user?.workspaceId ?? "", user?.id ?? "", preselectedDossierId);
  return <ContractEntry key={draftKey} unsavedDraftKey={draftKey} preselectedDossierId={preselectedDossierId} />;
}

function ContractEntry({ preselectedDossierId, unsavedDraftKey }: { preselectedDossierId: string; unsavedDraftKey: string }) {
  const { user, can } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const isMobile = useIsMobileViewport();
  const createContract = useCreateContract();
  const upsertApplicant = useApplicantUpsert();
  const [creatingDossier, setCreatingDossier] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [selectedTags, setSelectedTags] = useState<Tag[]>([]);
  const assignTagToContract = useAssignTagToContract();
  const removeTag = useRemoveTagFromContract();
  const updateContract = useUpdateContract();
  const [editing, setEditing] = useState<Contract | null>(null);
  const [editTags, setEditTags] = useState<Tag[]>([]);
  const [editingSheet, setEditingSheet] = useState(false);
  const genderFocusRef = useRef<HTMLButtonElement | null>(null);
  const addressContainerRef = useRef<HTMLDivElement | null>(null);
  const positionContainerRef = useRef<HTMLDivElement | null>(null);
  const assignmentContainerRef = useRef<HTMLDivElement | null>(null);
  const salaryContainerRef = useRef<HTMLDivElement | null>(null);
  const dossierSelectRef = useRef<HTMLSelectElement | null>(null);
  const durationInputRef = useRef<HTMLInputElement | null>(null);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);
  const workspaceId = user?.workspaceId ?? "";
  const userId = user?.id ?? "";
  const { data: dossiers = [] } = useDossiersList(workspaceId);
  const [sheetZoomMode, setSheetZoomMode] = useState<SpreadsheetZoomMode>(
    () => (localStorage.getItem(SHEET_ZOOM_MODE_STORAGE_KEY) === "custom" ? "custom" : "fit")
  );
  const [sheetZoomPercent, setSheetZoomPercent] = useState(() => {
    const value = Number(localStorage.getItem("new_contract_sheet_zoom_percent"));
    return SHEET_ZOOM_OPTIONS.includes(value as any) ? value : 100;
  });
  const [spreadsheetPageSize, setSpreadsheetPageSize] = useState(() =>
    readStoredPageSize("new_contract_sheet_page_size", 25)
  );
  const [entryMode, setEntryMode] = useState<"form" | "sheet">(
    () => (preselectedDossierId || localStorage.getItem("new_contract_entry_mode") === "form" ? "form" : "sheet")
  );
  const isSheetMode = entryMode === "sheet";
  useSpreadsheetSidebar(isSheetMode);
  const [isSheetFullscreen, setIsSheetFullscreen] = useState(false);

  const [msppModalOpen, setMsppModalOpen] = useState(false);
  const [msppHtml, setMsppHtml] = useState("");
  const [msppLoading, setMsppLoading] = useState(false);
  const { data: allAddresses = [] } = useAddresses(workspaceId);
  const { entries: salaryGrid, data: salaryGridData } = useSalaryGrid();
  const { data: allInstitutions = [] } = useInstitutions(workspaceId);

  const defaultDuration = useMemo(() => {
    const stored = localStorage.getItem("last_contract_duration");
    const parsed = stored ? parseInt(stored, 10) : 12;
    return isNaN(parsed) ? 12 : parsed;
  }, []);

  const defaultValues = useMemo<ContractFormSchema>(
    () => ({
      documentAlerts: [],
      identifierAlerts: [],
      gender: "",
      firstName: "",
      lastName: "",
      nif: "",
      ninu: "",
      salaryNumber: "",
      salaryText: "",
      position: "",
      assignment: "",
      address: "",
      dossierId: preselectedDossierId,
      durationMonths: defaultDuration
    }),
    [preselectedDossierId, defaultDuration]
  );

  // Opening a folder selects it even if the previous visit ended elsewhere.
  // Returning from preview resumes the user's last explicit selection instead.
  const [savedDraft] = useState(() => loadDraftValue<ContractFormSchema>(unsavedDraftKey));
  const initialValues = savedDraft ? {
    ...defaultValues, ...savedDraft,
    dossierId: preselectedDossierId && !state?.resumeDraft ? preselectedDossierId : savedDraft.dossierId ?? ""
  } : defaultValues;
  const appliedDossierId = useRef(savedDraft?.durationMonths ? savedDraft.dossierId : "");
  const creationForm = useForm<ContractFormSchema>({
    resolver: zodResolver(contractFormSchema), defaultValues: initialValues
  });
  const draftNif = creationForm.watch("nif");
  // ── NIF Lookup State ────────────────────────────────────────────────────────
  const [nifAlert, setNifAlert] = useState<{
    type: "renewal" | "not_found" | null;
    message: string;
    renewalContract?: { annee_fiscale: string };
  }>({ type: null, message: "" });
  const { fiscalYear } = useFiscalYear();
  const fiscalYearIsPast = isPastFiscalYear(fiscalYear);

  // Track which NIF was last processed to avoid double-processing
  const lastProcessedNif = useRef<string | null>(null);
  const swappedNif = useRef<string | null>(state?.swappedNif ?? null);

  const nifDigits = (draftNif ?? "").replace(/\D/g, "");
  const nifIsComplete = nifDigits.length === 10;

  const {
    data: nifLookup,
    isFetching: nifFetching,
    refetch: recheckNif,
    error: nifError,
  } = useNifLookupQuery(nifIsComplete ? draftNif : null, workspaceId);
  // Only the creation buffer is persisted as the new-contract draft.
  const match = nifLookup?.contracts.find(item => item.annee_fiscale === fiscalYear);
  const existing = isSheetMode ? undefined : editing ?? match?.contract;
  const existingForm = useForm<ContractFormSchema>({
    resolver: zodResolver(contractFormSchema), defaultValues
  });
  const resetExisting = existingForm.reset;
  useLayoutEffect(() => {
    if (existing) resetExisting(existingContractValues(existing));
  }, [existing, resetExisting]);
  const fieldsLockedByNif = Boolean(existing && !editing);
  const {
    control, register, handleSubmit, setValue, watch, setFocus,
    formState: { errors, isSubmitting, isDirty }
  } = existing ? existingForm : creationForm;
  const canEdit = can("contracts.edit");
  const changeTags = editing ? setEditTags : setSelectedTags;
  const [dossierChosen, setDossierChosen] = useState(Boolean(preselectedDossierId));
  const dossierField = register("dossierId", { onChange: () => { if (!existing) setDossierChosen(true); } });
  const durationField = register("durationMonths", { valueAsNumber: true });
  const dossierIdValue = watch("dossierId") ?? "";
  const selectedDossier = dossiers.find(d => d.id === dossierIdValue);
  const recentDossierId = preselectedDossierId && dossierIdValue ? dossierIdValue : undefined;
  const spreadsheetQueryParams = useMemo(
    () => ({
      workspaceId,
      sort: "createdAt_desc" as const,
      page: 1,
      pageSize: spreadsheetPageSize,
      onlyMine: true,
      dossierId: recentDossierId,
      userId
    }),
    [workspaceId, userId, spreadsheetPageSize, recentDossierId]
  );
  const { data: spreadsheetData, isLoading: spreadsheetLoading } = useContractsList(spreadsheetQueryParams);

  function selectDossier(id: string) {
    if (!existing) setDossierChosen(true);
    setValue("dossierId", id, { shouldDirty: true });
  }

  const salaryNumber = watch("salaryNumber");
  const documentAlerts = watch("documentAlerts");
  const identifierAlerts = watch("identifierAlerts");
  const genderValue = watch("gender");
  const durationValue = watch("durationMonths");
  const addressValue = watch("address");
  const positionValue = watch("position");
  const allPositions = useMemo(() => gridPositions(salaryGrid, genderValue), [salaryGrid, genderValue]);
  const availableSalaries = useMemo(() => approvedSalaries(salaryGrid, positionValue || ""), [salaryGrid, positionValue]);
  const salaryMismatch = salaryGridData !== undefined && salaryOutsideGrid(salaryGrid, positionValue || "", parseMoney(salaryNumber || ""), availableSalaries);
  const salaryItems = useMemo(() => availableSalaries.map(salary => ({ id: String(salary), label: String(salary) })), [availableSalaries]);
  useEffect(() => {
    if (existing && (!editing || (positionValue === editing.position && genderValue === editing.gender))) return;
    const title = genderedTitle(salaryGrid, positionValue || "", genderValue);
    if (title !== positionValue) setValue("position", title, { shouldDirty: true });
  }, [salaryGrid, positionValue, genderValue, setValue, existing, editing]);
  const nifValue = watch("nif");

  const isMedical = /infirmi|medecin|médecin|pharmacien|sage-femme|laboratoire/i.test(positionValue || "");

  useContractFormDraft(workspaceId && userId ? unsavedDraftKey : null, creationForm.getValues, creationForm.subscribe);

  function handleVerifyMspp() {
    const rawNif = (nifValue || "").replace(/\D/g, "");
    if (rawNif.length !== 10) {
      alert("Veuillez d'abord renseigner un NIF valide (10 chiffres).");
      return;
    }
    setMsppModalOpen(true);
  }

  // ── Autocomplete items ──────────────────────────────
  const addressItems = useMemo(
    () => allAddresses.map(address => ({ id: address.id, label: address.label })),
    [allAddresses]
  );
  const allPositionItems = useMemo(
    () => buildPositionSalaryItems(allPositions),
    [allPositions]
  );
  const getAssignmentItems = useCallback(
    () => allInstitutions.map(institution => ({
      id: institution.id,
      label: institution.label,
      sublabel: formatInstitutionLocation(institution),
      rankingBoost: getInstitutionAddressRankingBoost(institution, addressValue || "")
    })),
    [allInstitutions, addressValue]
  );

  const featuredAddress = useMemo(() => {
    const last = getLastChoice("address");
    return last ? { id: `last_${last}`, label: last } : undefined;
  }, []);

  const featuredPosition = useMemo(() => {
    return findFeaturedPositionSalaryItem(
      allPositionItems,
      getLastChoice("position"),
      getLastChoice("positionSalary")
    );
  }, [allPositionItems]);

  const featuredAssignment = useMemo(() => {
    const last = getLastChoice("assignment");
    return last ? { id: `last_${last}`, label: last } : undefined;
  }, []);

  useEffect(() => {
    if (!existing && durationValue) {
      localStorage.setItem("last_contract_duration", durationValue.toString());
    }
  }, [durationValue, existing]);

  useEffect(() => {
    const numeric = parseMoney(salaryNumber || "0");
    const computed = numeric ? numberToFrenchWords(numeric) : "";
    setValue("salaryText", computed, { shouldValidate: true, shouldDirty: true });
  }, [salaryNumber, setValue]);

  useEffect(() => {
    if (existing || (dossierIdValue && !selectedDossier)) return;
    if (appliedDossierId.current === selectedDossier?.id) return;
    appliedDossierId.current = selectedDossier?.id;
    if (selectedDossier?.defaultDurationMonths) {
      setValue("durationMonths", selectedDossier.defaultDurationMonths, { shouldDirty: true, shouldValidate: true });
    }
  }, [dossierIdValue, selectedDossier, setValue, existing]);

  // ── NIF Lookup Effect ────────────────────────────────────────────────────────
  useEffect(() => {
    if (editing || match) return;
    if (!nifIsComplete) {
      // Reset NIF-related state when NIF is cleared/incomplete
      if (nifAlert.type !== null) {
        setNifAlert({ type: null, message: "" });
      }
      return;
    }
    if (nifFetching) return;
    if (!nifLookup) return;

    // Avoid reprocessing the same NIF twice
    const formattedNif = `${nifDigits.slice(0,3)}-${nifDigits.slice(3,6)}-${nifDigits.slice(6,9)}-${nifDigits.slice(9)}`;
    const lookupKey = `${formattedNif}:${fiscalYear}:${nifLookup.contracts.map((contract) => `${contract.id_contrat}:${contract.annee_fiscale}`).join(",")}`;
    if (lastProcessedNif.current === lookupKey) return;
    lastProcessedNif.current = lookupKey;
    // A deliberate swap must not replace the entered data with lookup suggestions.
    if (swappedNif.current === formattedNif) return;

    const { identification, contracts } = nifLookup;

    if (!identification) {
      // NIF not found in identification table → manual entry
      setNifAlert({
        type: "not_found",
        message: "NIF introuvable dans la base d'identification. Saisie manuelle requise."
      });
      return;
    }

    // ── Auto-fill personal info ─────────────────────────────────────────────
    const fillIdentity = (field: "firstName" | "lastName" | "address" | "ninu" | "gender", value: string) => {
      setValue(field, value, { shouldDirty: true, shouldValidate: field === "gender" });
    };
    fillIdentity("firstName", identification.prenom);
    fillIdentity("lastName", identification.nom);
    fillIdentity("address", identification.adresse);
    if (identification.ninu) fillIdentity("ninu", identification.ninu);
    if (identification.sexe === "Homme" || identification.sexe === "Femme") {
      fillIdentity("gender", identification.sexe);
    }

    if (contracts.length === 0) {
      setNifAlert({ type: null, message: "" });
      return;
    }

    // Contract exists for a previous fiscal year → Renewal
    const latestContract = contracts[0]; // already ordered by created_at desc
    setValue("position", latestContract.titre, { shouldDirty: true });
    setValue("assignment", latestContract.lieu_affectation, { shouldDirty: true });
    setValue("salaryNumber", latestContract.salaire_en_chiffre?.toString() ?? latestContract.salaire, { shouldDirty: true });
    // Do NOT auto-fill durationMonths or annee_fiscale
    setNifAlert({
      type: "renewal",
      message: `Renouvellement détecté — données du contrat ${latestContract.annee_fiscale} pré-remplies. Vérifiez et ajustez si nécessaire.`,
      renewalContract: { annee_fiscale: latestContract.annee_fiscale }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiscalYear, nifLookup, nifFetching, nifIsComplete, editing, match]);

  useEffect(() => {
    if (!preselectedDossierId) localStorage.setItem("new_contract_entry_mode", entryMode);
  }, [entryMode, preselectedDossierId]);

  useEffect(() => {
    localStorage.setItem(SHEET_ZOOM_MODE_STORAGE_KEY, sheetZoomMode);
  }, [sheetZoomMode]);

  useEffect(() => {
    localStorage.setItem("new_contract_sheet_zoom_percent", String(sheetZoomPercent));
  }, [sheetZoomPercent]);

  useEffect(() => {
    localStorage.setItem("new_contract_sheet_page_size", String(spreadsheetPageSize));
  }, [spreadsheetPageSize]);

  useEffect(() => {
    if (!isSheetMode) {
      setIsSheetFullscreen(false);
    }
  }, [isSheetMode]);

  useEffect(() => {
    if (!(isSheetMode && isSheetFullscreen)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        setIsSheetFullscreen(false);
      }
    };
    document.body.classList.add("contracts-sheet-fullscreen-active");
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.classList.remove("contracts-sheet-fullscreen-active");
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isSheetMode, isSheetFullscreen]);

  // ── MSPP Verification Fetch ──────────────────────────────────────────
  useEffect(() => {
    if (msppModalOpen && nifValue) {
      setMsppLoading(true);
      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mspp-verify-proxy-v2?nif=${nifValue.replace(/\D/g, "")}`;
      fetchSupabaseFunction(url)
        .then(res => res.text())
        .then(html => {
          setMsppHtml(html);
          setMsppLoading(false);
        })
        .catch(err => {
          setMsppHtml(`<p style="color:red;padding:20px">Erreur: ${err.message}</p>`);
          setMsppLoading(false);
        });
    }
  }, [msppModalOpen, nifValue]);

  function handlePositionSelect(item: AutocompleteItem) {
    const selectedItem = allPositionItems.find((candidate) => candidate.id === item.id);
    const match = allPositions.find((position) => position.id === selectedItem?.positionId);
    if (match) {
      if (selectedItem?.salaryNumber !== undefined) {
        setValue("salaryNumber", selectedItem.salaryNumber.toString(), {
          shouldValidate: true,
          shouldDirty: true,
        });
      }
    }
  }

  async function persistContract(values: ContractFormSchema, mode: "save" | "print" | "preview") {
    if (!user || editing || match || nifFetching) return;
    if (isMobile && mode !== "save") return;
    if (values.dossierId && !dossiers.some(d => d.id === values.dossierId)) {
      setServerError("Ce dossier n’est plus disponible.");
      return;
    }
    setServerError(null);
    setSuccessMessage(null);

    // A colleague can create the contract while this form stays open.
    // Recheck before writing even the applicant's details.
    const latest = await recheckNif({ throwOnError: true });
    if (latest.data?.contracts.some(item => item.annee_fiscale === fiscalYear)) return;

    // Save choices for next time
    saveLastChoice("address", values.address);
    saveLastChoice("position", values.position);
    saveLastChoice("positionSalary", values.salaryNumber);
    saveLastChoice("assignment", values.assignment);

    const salaryNumberValue = parseMoney(values.salaryNumber);
    
    // Automatically learn new inputs for the suggestion lists
    const salaryValue = parseMoney(values.salaryNumber);
    learnSuggestions(values.address, values.position, values.assignment, salaryValue);

    const formattedFirstName = formatFirstName(values.firstName);
    const formattedLastName = formatLastName(values.lastName);

    // Keep a possible inversion out of the identity registry while previewing.
    const deferApplicant = mode === "preview" && nifPrefixWarning(values.nif, values.ninu)?.swap;
    const applicant = deferApplicant ? null : await upsertApplicant.mutateAsync({
      queueLocally: true,
      workspaceId: user.workspaceId,
      gender: values.gender as "Homme" | "Femme",
      firstName: formattedFirstName,
      lastName: formattedLastName,
      nif: values.nif?.trim() || null,
      ninu: values.ninu?.trim() || null,
      address: values.address
    });

    const contractPayload = {
      workspaceId: user.workspaceId,
      applicantId: applicant?.id ?? null,
      dossierId: values.dossierId?.trim() ? values.dossierId : null,
      status: mode === "preview" ? "draft" : "saisie",
      gender: values.gender as "Homme" | "Femme",
      firstName: formattedFirstName,
      lastName: formattedLastName,
      nif: values.nif?.trim() || null,
      ninu: values.ninu?.trim() || null,
      address: values.address,
      position: values.position,
      assignment: values.assignment,
      salaryNumber: salaryNumberValue,
      salaryText: values.salaryText,
      durationMonths: values.durationMonths,
      documentAlerts: values.documentAlerts,
      identifierAlerts: values.identifierAlerts,
      annee_fiscale: fiscalYear
    } as const;

    if (mode === "preview") {
      saveDraftContract(userId, contractPayload);
      const revision = loadUnsavedDraft<{ updatedAt: string }>(unsavedDraftKey)?.updatedAt;
      navigate("/app/contrats/preview", { replace: true, state: { revision, preselectedDossierId } });
      return;
    }

    const contract = await createContract.mutateAsync(contractPayload);
    
    if (selectedTags.length > 0) {
      await Promise.all(
        selectedTags.map(tag =>
          assignTagToContract.mutateAsync({ workspaceId, contractId: contract.id, tagId: tag.id })
        )
      );
    }

    clearUnsavedDraft(unsavedDraftKey);

    if (mode === "print") {
      navigate(`/app/contrats/print?ids=${contract.id}`);
      return;
    }

    if (mode === "save") {
      setSuccessMessage(navigator.onLine && !isSupabaseRestricted()
        ? "Contrat enregistré. Prêt pour une nouvelle saisie."
        : "Contrat enregistré sur cet appareil, disponible pour impression. Synchronisation au retour de la connexion.");
      setSelectedTags([]);
      resetForNextContract();
      requestAnimationFrame(() => creationForm.setFocus("nif"));
      return;
    }

    navigate(`/app/contrats/${contract.id}`);
  }

  function cancelExistingEdit() {
    setEditing(null);
    setServerError(null);
    if (match) resetExisting(existingContractValues(match.contract));
  }

  const saveExisting = existingForm.handleSubmit(async values => {
    if (!editing || !canEdit || editing.workspaceId !== workspaceId || isSubmitting) return;
    setServerError(null);
    try {
      const update = await existingContractUpdate(editing, values);
      if (update) await updateContract.mutateAsync(update);
      const previous = editing.tags ?? [];
      const added = editTags.filter(tag => !previous.some(item => item.id === tag.id));
      const removed = previous.filter(tag => !editTags.some(item => item.id === tag.id));
      const params = { workspaceId, contractId: editing.id };
      await Promise.all([
        ...added.map(tag => assignTagToContract.mutateAsync({ ...params, tagId: tag.id })),
        ...removed.map(tag => removeTag.mutateAsync({ ...params, tagId: tag.id }))
      ]);
      creationForm.setValue("nif", "", { shouldDirty: true });
      lastProcessedNif.current = null;
      setEditing(null);
      setSuccessMessage("Contrat mis à jour.");
      requestAnimationFrame(() => creationForm.setFocus("nif"));
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "Impossible de modifier le contrat.");
    }
  });

  const onSubmit = (mode: "save" | "print" | "preview") =>
    handleSubmit(async (values) => {
      try {
        await persistContract(values, mode);
      } catch (error) {
        console.error(error);
        setServerError(
          error instanceof Error
            ? error.message
            : "Impossible d'enregistrer le contrat. Réessayez."
        );
      }
    });

  function handleGenderSelect(value: "Homme" | "Femme") {
    setValue("gender", value, { shouldValidate: true, shouldDirty: true });
    focusFormField("ninu");
  }

  function handleGenderKey(event: React.KeyboardEvent<HTMLDivElement>) {
    const key = event.key.toLowerCase();
    if (key === "f") {
      event.preventDefault();
      handleGenderSelect("Femme");
    }
    if (key === "m") {
      event.preventDefault();
      handleGenderSelect("Homme");
    }
  }

  function focusFormField(target: "firstName" | "lastName" | "gender" | "ninu" | "address" | "position" | "assignment" | "salaryNumber" | "dossierId" | "durationMonths" | "submit") {
    window.requestAnimationFrame(() => {
      if (target === "firstName" || target === "lastName" || target === "ninu") {
        setFocus(target);
        return;
      }
      if (target === "gender") {
        genderFocusRef.current?.focus();
        return;
      }
      if (target === "address") {
        addressContainerRef.current?.querySelector<HTMLInputElement>("input")?.focus();
        return;
      }
      if (target === "position") {
        positionContainerRef.current?.querySelector<HTMLInputElement>("input")?.focus();
        return;
      }
      if (target === "assignment") {
        assignmentContainerRef.current?.querySelector<HTMLInputElement>("input")?.focus();
        return;
      }
      if (target === "salaryNumber") {
        salaryContainerRef.current?.querySelector<HTMLInputElement>("input")?.focus();
        return;
      }
      if (target === "dossierId") {
        dossierSelectRef.current?.focus();
        return;
      }
      if (target === "durationMonths") {
        durationInputRef.current?.focus();
        return;
      }
      saveButtonRef.current?.focus();
    });
  }

  function handleFormKeyDown(event: React.KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter") return;
    if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)) return;

    const targetName = event.target.name;
    const nextFieldMap: Partial<Record<string, Parameters<typeof focusFormField>[0]>> = {
      nif: "firstName",
      firstName: "lastName",
      lastName: "gender",
      ninu: "address",
      address: "position",
      position: "assignment",
      assignment: "salaryNumber",
      salaryNumber: "dossierId",
      dossierId: "durationMonths",
      durationMonths: "submit"
    };

    const nextField = nextFieldMap[targetName];
    if (!nextField) return;

    event.preventDefault();
    focusFormField(nextField);
  }

  function resetForNextContract() {
    swappedNif.current = null;
    const currentDossier = creationForm.getValues("dossierId");
    creationForm.reset({
      ...defaultValues,
      dossierId: currentDossier,
      durationMonths: dossiers.find(item => item.id === currentDossier)?.defaultDurationMonths ?? defaultDuration
    });
  }

  function handleClearForm() {
    if (isSubmitting) return;

    resetForNextContract();
    clearUnsavedDraft(unsavedDraftKey);
    setSelectedTags([]);
    setNifAlert({ type: null, message: "" });
    setMsppModalOpen(false);
    setMsppHtml("");
    setMsppLoading(false);
    setServerError(null);
    setSuccessMessage(null);
    lastProcessedNif.current = null;
    requestAnimationFrame(() => creationForm.setFocus("nif"));
  }

  const sheetControls = isSheetMode ? (
    <div className="sheet-top-controls" aria-label="Options du tableur">
      <button
        type="button"
        className={`icon-btn ${sheetZoomMode === "fit" ? "primary" : ""}`}
        title="Ajuster les colonnes à la largeur disponible"
        aria-label="Ajuster les colonnes"
        onClick={() => setSheetZoomMode("fit")}
      >
        <span className="material-symbols-rounded">fit_screen</span>
      </button>
      <label className="sheet-control-select" title="Zoom du tableur">
        <span className="material-symbols-rounded">zoom_in</span>
        <select
          value={sheetZoomMode === "fit" ? "fit" : String(sheetZoomPercent)}
          onChange={(event) => {
            if (event.target.value === "fit") {
              setSheetZoomMode("fit");
              return;
            }
            setSheetZoomMode("custom");
            setSheetZoomPercent(Number(event.target.value));
          }}
          aria-label="Zoom du tableur"
        >
          <option value="fit">Ajuster</option>
          {SHEET_ZOOM_OPTIONS.map((value) => (
            <option key={value} value={value}>{value}%</option>
          ))}
        </select>
      </label>
      <label className="sheet-control-select" title="Contrats maximum affichés">
        <span className="material-symbols-rounded">view_week</span>
        <select
          value={spreadsheetPageSize}
          onChange={(event) => setSpreadsheetPageSize(Number(event.target.value))}
          aria-label="Contrats maximum affichés"
        >
          {CONTRACT_PAGE_SIZE_OPTIONS.map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
      </label>
    </div>
  ) : null;



  return (
    <div className={`page-container contract-editor-page ${!isSheetMode ? "contract-editor-form-mode" : ""}`}>
      <div className="section-header page-header">
        <div>
          <span className="page-eyebrow">Contrats</span>
          <div className="contract-title-line">
            <h1 className="section-title">Nouveau contrat</h1>
            {!isSheetMode && !fieldsLockedByNif && <SpreadsheetRowMenu rowKey="new-contract-form" label="Actions du nouveau contrat"
              actions={[{ icon: "warning", label: alertsMenuLabel(contractAlertCount({ documentAlerts, identifierAlerts })), onClick: () => setAlertsOpen(true) }]} />}
            {!isSheetMode && !existing ? (
              <button
                type="button"
                className="icon-btn contract-clear-form-btn"
                title="Effacer les informations saisies"
                aria-label="Effacer les informations saisies"
                onClick={handleClearForm}
                disabled={isSubmitting}
              >
                <span className="material-symbols-rounded">delete_sweep</span>
              </button>
            ) : null}
          </div>
          <div className={`contract-fiscal-year-badge ${fiscalYearIsPast ? "is-past" : ""}`}>
            <span className="material-symbols-rounded">calendar_month</span>
            Année fiscale {fiscalYear}
          </div>
        </div>
        <div className="new-contract-header-actions">
          <div className="entry-mode-switch" role="group" aria-label="Mode de saisie">
            <button type="button" className={!isSheetMode ? "active" : ""} disabled={editingSheet} onClick={() => setEntryMode("form")}>
              <span className="material-symbols-rounded">description</span>
              Formulaire
            </button>
            <button type="button" className={isSheetMode ? "active" : ""} disabled={!!editing} onClick={() => setEntryMode("sheet")}>
              <span className="material-symbols-rounded">table_view</span>
              Tableur
            </button>
          </div>

        </div>
      </div>

      {creatingDossier && can("dossiers.manage") && <DossierForm workspaceId={workspaceId} dossiers={dossiers}
        onClose={() => setCreatingDossier(false)}
        onSaved={dossier => {
          selectDossier(dossier.id);
          setSuccessMessage(null);
          setServerError(null);
          setCreatingDossier(false);
        }} />}
      {alertsOpen && <ContractAlertsDialog initial={documentAlerts} initialIdentifiers={identifierAlerts} onClose={() => setAlertsOpen(false)}
        onSave={(alerts, identifiers) => {
          setValue("documentAlerts", alerts, { shouldDirty: true });
          setValue("identifierAlerts", identifiers, { shouldDirty: true });
        }} />}
      {!isSheetMode ? (
      <form key={existing?.id ?? "new"}
        className={`card form-compact contract-quick-form ${existing ? "is-existing-entry" : ""} ${editing ? "is-entry-editing" : ""} ${fiscalYearIsPast ? "fiscal-year-past-outline" : ""}`}
        onSubmit={existing ? event => event.preventDefault() : onSubmit("save")} onKeyDown={handleFormKeyDown}>
        {existing && <ExistingContractActions contract={existing} editing={!!editing} busy={isSubmitting}
          onEdit={canEdit ? () => {
            setServerError(null);
            setSuccessMessage(null);
            setEditTags(existing.tags ?? []);
            setEditing(existing);
          } : undefined}
          onCancel={cancelExistingEdit} onSave={() => void saveExisting()} />}
        {selectedDossier && <ContractDossierBanner dossier={selectedDossier} dossiers={dossiers} />}
        {!existing && <NifPrefixWarning nif={nifValue} ninu={watch("ninu")} disabled={isSubmitting}
          onSwap={swap => {
            swappedNif.current = swap.nif;
            lastProcessedNif.current = null;
            setNifAlert({ type: null, message: "" });
            setMsppModalOpen(false);
            setServerError(null);
            setValue("nif", swap.nif, { shouldDirty: true, shouldValidate: true });
            setValue("ninu", swap.ninu, { shouldDirty: true, shouldValidate: true });
          }} />}
        <RestrictionWarning nif={nifValue} />
        <EditorMandateAlert current={!existing} contract={{ ...existing, workspaceId, durationMonths: durationValue, annee_fiscale: fiscalYear }} />
        {fiscalYearIsPast ? (
          <div className="fiscal-year-contract-warning" role="alert">
            <span className="material-symbols-rounded">warning</span>
            <div>
              <strong>Attention : année fiscale passée ({fiscalYear})</strong>
              <span>Ce contrat sera enregistré dans un exercice déjà terminé.</span>
            </div>
          </div>
        ) : null}
        {/* ── NIF Alert Banner ──────────────────────────────────────────────── */}
        {!existing && nifAlert.type === "renewal" && (
          <div style={{
            display: "flex", alignItems: "flex-start", gap: "10px",
            padding: "10px 14px", borderRadius: "8px", marginBottom: "12px",
            background: "rgba(234,179,8,0.10)", border: "1px solid rgba(234,179,8,0.40)",
            color: "var(--warning, #ca8a04)"
          }}>
            <span className="material-symbols-rounded" style={{ fontSize: "18px", flexShrink: 0, marginTop: "1px" }}>autorenew</span>
            <span style={{ fontSize: "13px", lineHeight: 1.45 }}>{nifAlert.message}</span>
          </div>
        )}
        {nifAlert.type === "not_found" && null}
        {nifError && null}

        <div className="form-grid compact">
          <div className="field contract-compact-field contract-nif-field">
            <div className="contract-input-with-status">
              <input
                className="input"
                placeholder="NIF * — 000-000-000-0"
                aria-label="NIF"
                onBeforeInput={(e) => prepareNifDigitOverwrite(e.currentTarget, (e.nativeEvent as InputEvent).data)}
                {...register("nif", {
                  onChange: (e) => {
                    setMsppModalOpen(false);
                    swappedNif.current = null;
                    lastProcessedNif.current = null;
                    setNifAlert({ type: null, message: "" });
                    const nif = formatNifInputElement(e.target);
                    const target = editing ? existingForm : creationForm;
                    target.setValue("nif", nif, { shouldDirty: true, shouldValidate: true });
                  }
                })}
                style={errors.nif ? { borderColor: "red" } : undefined}
                disabled={isSubmitting}
                autoFocus
              />
              {nifFetching ? (
                <span className="contract-input-status" role="status" aria-label="Vérification du NIF en cours" title="Vérification du NIF en cours">
                  <span className="material-symbols-rounded is-spinning">sync</span>
                </span>
              ) : null}
              {!nifFetching && nifLookup?.identification && !existing ? (
                <span className="contract-input-status is-success" role="status" aria-label="NIF identifié" title="NIF identifié">
                  <span className="material-symbols-rounded">check_circle</span>
                </span>
              ) : null}
            </div>
            {errors.nif ? <span className="form-error">{errors.nif.message}</span> : null}
          </div>

          <label className="field contract-compact-field">
            <input
              className="input"
              placeholder="Prénom *"
              aria-label="Prénom"
              {...register("firstName")}
              readOnly={fieldsLockedByNif || isSubmitting}
            />
            {errors.firstName ? <span className="form-error">{errors.firstName.message}</span> : null}
          </label>

          <label className="field contract-compact-field">
            <input
              className="input"
              placeholder="Nom *"
              aria-label="Nom"
              {...register("lastName")}
              readOnly={fieldsLockedByNif || isSubmitting}
            />
            {errors.lastName ? <span className="form-error">{errors.lastName.message}</span> : null}
          </label>

          <div className="field contract-compact-field">
            <input type="hidden" {...register("gender")} />
            <div
              className="gender-toggle"
              role="radiogroup"
              aria-label="Sexe"
              onKeyDown={handleGenderKey}
            >
              <button
                type="button"
                ref={genderFocusRef}
                className={`gender-option ${genderValue === "Femme" ? "active" : ""}`}
                role="radio"
                disabled={fieldsLockedByNif || isSubmitting}
                aria-checked={genderValue === "Femme"}
                tabIndex={genderValue === "Femme" || genderValue === "" ? 0 : -1}
                onClick={() => handleGenderSelect("Femme")}
              >
                F · Femme
              </button>
              <button
                type="button"
                className={`gender-option ${genderValue === "Homme" ? "active" : ""}`}
                role="radio"
                disabled={fieldsLockedByNif || isSubmitting}
                aria-checked={genderValue === "Homme"}
                tabIndex={genderValue === "Homme" ? 0 : -1}
                onClick={() => handleGenderSelect("Homme")}
              >
                M · Homme
              </button>
            </div>
            {errors.gender ? <span className="form-error">{errors.gender.message}</span> : null}
          </div>

          <label className="field contract-compact-field">
            <input
              className="input"
              placeholder="NINU facultatif — 0000000000"
              aria-label="NINU facultatif"
              readOnly={fieldsLockedByNif || isSubmitting}
              {...register("ninu", {
                onChange: (e) => {
                  let val = e.target.value.replace(/\D/g, "");
                  if (val.length > 10) val = val.slice(0, 10);
                  setValue("ninu", val, { shouldDirty: true, shouldValidate: true });
                  if (val.length === 10) {
                    focusFormField("address");
                  }
                }
              })}
              style={errors.ninu ? { borderColor: "red" } : undefined}
            />
            {errors.ninu ? <span className="form-error">{errors.ninu.message}</span> : null}
          </label>

          <div className="field contract-compact-field" ref={addressContainerRef}>
            <AutocompleteField
              disabled={fieldsLockedByNif || isSubmitting}
              value={addressValue}
              onChange={(val) => setValue("address", val, { shouldValidate: true, shouldDirty: true })}
              onAfterSelect={() => positionContainerRef.current?.querySelector("input")?.focus()}
              featuredItem={featuredAddress}
              items={addressItems}
              placeholder="Adresse *"
              ariaLabel="Adresse"
              hasError={!!errors.address}
              name="address"
              pinCategory="address"
            />
            {errors.address ? <span className="form-error">{errors.address.message}</span> : null}
          </div>

          <div className="field contract-compact-field contract-position-field" ref={positionContainerRef}>
            <AutocompleteField
              disabled={fieldsLockedByNif || isSubmitting}
              value={positionValue}
              onChange={(val) => setValue("position", val, { shouldValidate: true, shouldDirty: true })}
              onSelect={handlePositionSelect}
              onAfterSelect={() => assignmentContainerRef.current?.querySelector("input")?.focus()}
              featuredItem={featuredPosition}
              items={allPositionItems}
              placeholder="Poste *"
              ariaLabel="Poste"
              style={isMedical ? { paddingRight: "42px" } : undefined}
              hasError={!!errors.position}
              name="position"
              pinCategory="position"
            />
            {isMedical ? (
              <button
                type="button"
                className="icon-btn contract-mspp-button"
                title="Vérifier le permis MSPP"
                aria-label="Vérifier le permis MSPP"
                onClick={handleVerifyMspp}
              >
                <span className="material-symbols-rounded">verified_user</span>
              </button>
            ) : null}
            {errors.position ? <span className="form-error">{errors.position.message}</span> : null}
          </div>

          <div className="field contract-compact-field" ref={assignmentContainerRef}>
            <Watch control={control} name="assignment" render={value => (
              <AutocompleteField
                disabled={fieldsLockedByNif || isSubmitting}
                value={value}
                onChange={(val) => setValue("assignment", val, { shouldValidate: true, shouldDirty: true })}
                onAfterSelect={() => focusFormField("salaryNumber")}
                featuredItem={featuredAssignment}
                items={getAssignmentItems}
                placeholder="Affectation *"
                ariaLabel="Affectation"
                hasError={!!errors.assignment}
                name="assignment"
                pinCategory="assignment"
              />
            )} />
            {errors.assignment ? <span className="form-error">{errors.assignment.message}</span> : null}
          </div>

          <div className="field contract-compact-field" ref={salaryContainerRef}>
            <AutocompleteField
              disabled={fieldsLockedByNif || isSubmitting}
              value={salaryNumber}
              onChange={(val) => {
                setValue("salaryNumber", val, { shouldValidate: true, shouldDirty: true });
              }}
              items={salaryItems}
              placeholder="Salaire HTG *"
              ariaLabel="Salaire en gourdes"
              hasError={!!errors.salaryNumber || salaryMismatch}
              name="salaryNumber"
              showAllOnFocus={availableSalaries.length > 1}
            />
            {errors.salaryNumber ? <span className="form-error">{errors.salaryNumber.message}</span> : null}
          </div>

          <label className="field contract-compact-field">
            <input
              id="salaryText"
              className="input"
              placeholder="Salaire en lettres (automatique)"
              aria-label="Salaire en lettres"
              {...register("salaryText")}
              readOnly
              tabIndex={-1}
            />
          </label>

          <div className="field contract-compact-field contract-dossier-field span-2">
            <div className="field-inline-actions">
              <select
                className="select filing-select"
                aria-label="Dossier facultatif"
                {...dossierField}
                disabled={isSubmitting || fieldsLockedByNif}
                value={dossierIdValue}
                ref={(element) => {
                  dossierField.ref(element);
                  dossierSelectRef.current = element;
                }}
              >
                <DossierSelectOptions dossiers={dossiers} emptyLabel="Dossier facultatif" />
              </select>
              {!fieldsLockedByNif && can("dossiers.manage") && <button
                type="button"
                className="icon-btn"
                title="Créer un dossier"
                aria-label="Créer un dossier"
                aria-haspopup="dialog"
                onClick={() => setCreatingDossier(true)}
              >
                <span className="material-symbols-rounded">create_new_folder</span>
              </button>}
            </div>
          </div>

          <label className="field contract-compact-field contract-duration-field">
            <div className="contract-input-suffix">
              <input
                className="input"
                type="number"
                min="1"
                max="12"
                placeholder="Durée *"
                aria-label="Durée du contrat en mois"
                {...durationField}
                readOnly={fieldsLockedByNif || isSubmitting}
                ref={(element) => {
                  durationField.ref(element);
                  durationInputRef.current = element;
                }}
              />
              <span>mois</span>
            </div>
            {errors.durationMonths ? <span className="form-error">{errors.durationMonths.message}</span> : null}
          </label>

          <div className="field contract-compact-field span-2">
            <TagSelector
              workspaceId={workspaceId}
              selectedTags={editing ? editTags : existing ? existing.tags ?? [] : selectedTags}
              onAssignTag={(tag) =>
                changeTags(prev => prev.some((item) => item.id === tag.id) ? prev : [...prev, tag])
              }
              onRemoveTag={(tagId) => changeTags(prev => prev.filter(t => t.id !== tagId))}
              disabled={fieldsLockedByNif || assignTagToContract.isPending || isSubmitting}
            />
          </div>
        </div>

        {serverError ? <div className="app-toast app-toast-error" role="alert"><span className="material-symbols-rounded">error</span><span>{serverError}</span><button type="button" onClick={() => setServerError(null)} aria-label="Fermer"><span className="material-symbols-rounded">close</span></button></div> : null}
        {successMessage ? <div className="app-toast app-toast-success" role="status"><span className="material-symbols-rounded">check_circle</span><span>{successMessage}</span><button type="button" onClick={() => setSuccessMessage(null)} aria-label="Fermer"><span className="material-symbols-rounded">close</span></button></div> : null}

        {!existing && <div className="form-actions form-actions-sticky">
          <div className="form-save-status" aria-live="polite">
            <span className="material-symbols-rounded">{isSubmitting ? "sync" : isDirty ? "cloud_done" : "check_circle"}</span>
            <span>{isSubmitting ? "Enregistrement…" : isDirty ? "Brouillon enregistré automatiquement" : "Aucune modification en attente"}</span>
          </div>
          <button
            ref={saveButtonRef}
            className="btn btn-primary"
            type="submit"
            disabled={isSubmitting || nifFetching}
          >
            <span className="material-symbols-rounded icon">save</span>
            Enregistrer
          </button>
          {!isMobile ? (
            <>
              <button
                className="btn btn-outline"
                type="button"
                onClick={onSubmit("preview")}
                disabled={isSubmitting || nifFetching}
              >
                <span className="material-symbols-rounded icon">visibility</span>
                Aperçu
              </button>
              <button
                className="btn btn-outline"
                type="button"
                onClick={onSubmit("print")}
                disabled={isSubmitting || nifFetching}
              >
                <span className="material-symbols-rounded icon">print</span>
                Imprimer
              </button>
            </>
          ) : null}
        </div>}
      </form>
      ) : (
        <div className={`${isSheetFullscreen ? "contracts-sheet-fullscreen" : "card contract-sheet-card"} ${fiscalYearIsPast ? "fiscal-year-past-outline" : ""}`}>
          {fiscalYearIsPast && (
            <div className="fiscal-year-sheet-warning" role="alert">
              <span className="material-symbols-rounded">warning</span>
              Année fiscale passée : {fiscalYear}
            </div>
          )}
          <div className={isSheetFullscreen ? "contracts-sheet-fullscreen-body" : "contract-sheet-body"}>
            <ContractsSpreadsheetView
              key={`${workspaceId}:${userId}`}
              workspaceId={workspaceId}
              userId={userId}
              dossierScope={preselectedDossierId}
              initialDossierId={dossierChosen || dossierIdValue ? dossierIdValue : undefined}
              onDossierChange={selectDossier}
              contracts={spreadsheetData?.items ?? []}
              isLoading={spreadsheetLoading}
              canEdit={canEdit}
              onEditingChange={setEditingSheet}
              canDelete={can("contracts.delete")}
              onPrintContract={can("contracts.print") ? contractId => navigate(`/app/contrats/print?ids=${encodeURIComponent(contractId)}`) : undefined}
              zoomMode={sheetZoomMode}
              zoomPercent={sheetZoomPercent}
              controls={
                <>
                  {sheetControls}
                  <button
                    type="button"
                    className={`icon-btn ${isSheetFullscreen ? "primary" : ""}`}
                    title={isSheetFullscreen ? "Réduire le tableur" : "Afficher le tableur en plein écran"}
                    onMouseDown={event => event.preventDefault()}
                    onClick={() => setIsSheetFullscreen(previous => !previous)}
                    aria-label={isSheetFullscreen ? "Réduire le tableur" : "Agrandir le tableur"}
                  >
                    <span className="material-symbols-rounded" aria-hidden="true">
                      {isSheetFullscreen ? "fullscreen_exit" : "fullscreen"}
                    </span>
                  </button>
                </>
              }
            />
          </div>
        </div>
      )}

      {/* ── Modal MSPP ──────────────────────────────────── */}
      {msppModalOpen && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setMsppModalOpen(false); }}
          style={{
            position: "fixed", inset: 0, zIndex: 1000,
            background: "rgba(0,0,0,0.5)",
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: "16px"
          }}
        >
          <div style={{
            background: "var(--panel, #fff)",
            borderRadius: "12px",
            width: "100%",
            maxWidth: "520px",
            maxHeight: "80vh",
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            boxShadow: "0 20px 60px rgba(0,0,0,0.3)"
          }}>
            <div style={{
              display: "flex", alignItems: "center", justifyContent: "space-between",
              padding: "12px 16px",
              borderBottom: "1px solid var(--border, #eee)"
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span className="material-symbols-rounded" style={{ fontSize: "20px", color: "var(--accent, #10b981)" }}>verified_user</span>
                <span style={{ fontWeight: 600, fontSize: "14px" }}>Vérification MSPP</span>
              </div>
              <button
                type="button"
                onClick={() => setMsppModalOpen(false)}
                style={{ background: "none", border: "none", cursor: "pointer", padding: "4px", lineHeight: 1 }}
              >
                <span className="material-symbols-rounded" style={{ fontSize: "20px", color: "var(--ink-muted, #666)" }}>close</span>
              </button>
            </div>
            <div style={{ flex: 1, position: "relative", minHeight: "320px", display: "flex", flexDirection: "column" }}>
              {msppLoading && (
                <div style={{
                  position: "absolute", inset: 0, zIndex: 10,
                  background: "var(--panel, #fff)",
                  display: "flex", alignItems: "center", justifyContent: "center", gap: "12px"
                }}>
                  <span className="material-symbols-rounded is-spinning" style={{ color: "var(--accent, #10b981)" }}>sync</span>
                  <span style={{ fontSize: "13px", color: "var(--ink-muted, #666)" }}>Chargement du MSPP...</span>
                </div>
              )}
              <iframe
                srcDoc={msppHtml}
                title="Vérification du permis MSPP"
                style={{ flex: 1, border: "none" }}
              />
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
