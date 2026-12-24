import { createContext, lazy, Suspense, useContext } from "react";
import { RestrictionRegistry } from "../features/restrictions/RestrictionRegistry";
import { RestrictionsPage } from "../features/restrictions/RestrictionsPage";
import { SalaryGridPage } from "../features/salary-grid/SalaryGridPage";
import { InstitutionsPage } from "../features/institutions/InstitutionsPage";
import { createBrowserRouter, createRoutesFromElements, Navigate, Route, RouterProvider } from "react-router-dom";
import { AppLayout } from "./layouts/AppLayout";
import { LoginPage } from "../features/auth/LoginPage";
import { RequireAuth } from "../features/auth/RequireAuth";
import { ContractsListPage } from "../features/contracts/ContractsListPage";
import { ContractNewPage } from "../features/contracts/ContractNewPage";
import { ContractDetailPage } from "../features/contracts/ContractDetailPage";
import { PrintHistoryPage } from "../features/contracts/PrintHistoryPage";
import { ContractsPrintPage } from "../features/contracts/ContractsPrintPage";
import { ContractPreviewPage } from "../features/contracts/ContractPreviewPage";
import { ContractEditPage } from "../features/contracts/ContractEditPage";
import { DraftsPage } from "../features/settings/DraftsPage";
import { SuggestionsSettingsPage } from "../features/settings/SuggestionsSettingsPage";
import { SettingsPage } from "../features/settings/SettingsPage";
import { BackupSqlPage } from "../features/settings/BackupSqlPage";
import { UserManagementPage } from "../features/settings/UserManagementPage";
import { DisplaySettingsPage } from "../features/settings/DisplaySettingsPage";
import { GeneralSettingsPage } from "../features/settings/GeneralSettingsPage";
import { PasswordSettingsPage } from "../features/settings/PasswordSettingsPage";
import { IdentificationPage } from "../features/identification/IdentificationPage";
import { RequirePermission } from "../features/auth/RequirePermission";
import { AuditPage } from "../features/audit/AuditPage";
import { TasksPage } from "../features/tasks/TasksPage";
import { TaskContractPage } from "../features/tasks/TaskContractPage";
import { TrashPage } from "../features/settings/TrashPage";
import { DesktopOnlyContractFeature } from "../features/contracts/DesktopOnlyContractFeature";

import { ListsPage } from "../features/lists/ListsPage";
import { DossiersPage } from "../features/dossiers/DossiersPage";

const StatisticsPage = lazy(() => import("../features/statistics/StatisticsPage").then(
  ({ StatisticsPage }) => ({ default: StatisticsPage })
));
const SpellingPage = lazy(() => import("../features/spelling/SpellingPage"));

const StorageReady = createContext(false);

function Workspace() {
  const ready = useContext(StorageReady);
  return <RequireAuth>
    {ready ? <RestrictionRegistry><AppLayout /></RestrictionRegistry> : (
      <main className="print-stack"><p role="status">Ouverture des données locales…</p></main>
    )}
  </RequireAuth>;
}

// A single data router lets pending edits block links, programmatic navigation and browser history.
const router = createBrowserRouter(createRoutesFromElements(
    <>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<Navigate to="/app/contrats" replace />} />
      <Route path="/app" element={<Workspace />}>
        <Route path="contrats" element={<ContractsListPage />} />
        <Route path="contrats/historique-impressions" element={<DesktopOnlyContractFeature><PrintHistoryPage /></DesktopOnlyContractFeature>} />
        <Route path="grille-salariale" element={<Navigate to="/app/parametres/grille-salariale" replace />} />
        <Route path="listes" element={<ListsPage />} />
        <Route path="taches" element={<TasksPage />} />
        <Route path="taches/contrat/:nif" element={<TaskContractPage />} />
        <Route path="dossiers" element={<DossiersPage />} />
        <Route path="contrats/nouveau" element={<RequirePermission permission="contracts.create"><ContractNewPage /></RequirePermission>} />
        <Route path="contrats/preview" element={<RequirePermission permission="contracts.create"><DesktopOnlyContractFeature><ContractPreviewPage /></DesktopOnlyContractFeature></RequirePermission>} />
        <Route path="contrats/:contractId/modifier" element={<RequirePermission permission="contracts.edit"><ContractEditPage /></RequirePermission>} />
        <Route path="contrats/:contractId" element={<DesktopOnlyContractFeature><ContractDetailPage /></DesktopOnlyContractFeature>} />
        <Route path="contrats/print" element={<RequirePermission permission="contracts.print"><DesktopOnlyContractFeature><ContractsPrintPage /></DesktopOnlyContractFeature></RequirePermission>} />
        <Route path="statistiques" element={
          <RequirePermission permission="statistics.view">
            <Suspense fallback={null}><StatisticsPage /></Suspense>
          </RequirePermission>
        } />
        <Route path="audit" element={<RequirePermission permission="audit.view"><AuditPage /></RequirePermission>} />
        <Route path="identification" element={<RequirePermission permission="identification.manage"><IdentificationPage /></RequirePermission>} />
        <Route path="parametres" element={<SettingsPage />} />
        <Route path="parametres/grille-salariale" element={<SalaryGridPage />} />
        <Route path="parametres/restrictions" element={<RestrictionsPage />} />
        <Route path="parametres/institutions" element={<InstitutionsPage />} />
        <Route path="parametres/orthographe" element={<Suspense fallback={null}><SpellingPage /></Suspense>} />
        <Route path="institutions" element={<Navigate to="/app/parametres/institutions" replace />} />
        <Route path="parametres/mot-de-passe" element={<PasswordSettingsPage />} />
        <Route path="parametres/drafts" element={<RequirePermission permission="settings.manage"><DraftsPage /></RequirePermission>} />
        <Route path="parametres/draft-html" element={<Navigate to="/app/parametres/drafts" replace />} />
        <Route path="parametres/suggestions" element={<RequirePermission permission="settings.manage"><SuggestionsSettingsPage /></RequirePermission>} />
        <Route path="parametres/backup-sql" element={<RequirePermission permission="settings.manage"><BackupSqlPage /></RequirePermission>} />
        <Route path="parametres/utilisateurs" element={<RequirePermission permission="users.manage"><UserManagementPage /></RequirePermission>} />
        <Route path="parametres/affichage" element={<RequirePermission permission="settings.manage"><DisplaySettingsPage /></RequirePermission>} />
        <Route path="parametres/general" element={<RequirePermission permission="settings.manage"><GeneralSettingsPage /></RequirePermission>} />
        <Route path="parametres/corbeille" element={<RequirePermission permission="settings.manage"><TrashPage /></RequirePermission>} />
      </Route>
      <Route path="*" element={<Navigate to="/app/contrats" replace />} />
    </>
), { basename: import.meta.env.BASE_URL });

export function AppRoutes({ storageReady }: { storageReady: boolean }) {
  return <StorageReady.Provider value={storageReady}><RouterProvider router={router} /></StorageReady.Provider>;
}
