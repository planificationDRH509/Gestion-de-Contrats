import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { ContractList } from "./listModel";
import { ListsPage } from "./ListsPage";
const mocks = vi.hoisted(() => ({
  role: 'admin', mobile: false, lists: [] as ContractList[], candidates: [] as object[],
  mutate: vi.fn(), exportExcel: vi.fn(), grid: vi.fn(), error: null as Error | null
}));
vi.mock('../auth/auth', () => ({ useAuth: () => ({user: { id:'u',workspaceId:'w',role:mocks.role },can: () => mocks.role !== 'reader'}) }));
vi.mock('../../lib/useIsMobileViewport', () => ({ useIsMobileViewport: () => mocks.mobile }));
vi.mock('./listsApi', () => ({useContractLists: () => ({data:mocks.lists,isPending:false,error:null,refetch:vi.fn().mockResolvedValue({data:mocks.lists})}),useListOperation: () => ({mutateAsync:mocks.mutate,isPending:false,error:mocks.error})}));
vi.mock('../contracts/contractsApi', () => ({useContractsList: () => ({data:{items:mocks.candidates},isPending:false})}));
vi.mock('../salary-grid/salaryGridApi', () => ({useSalaryGrid: () => ({data:[],refetch:mocks.grid})}));
vi.mock('./ListAssignmentDialog', () => ({ListAssignmentDialog: () => <div role="dialog" aria-label="Déplacement" /> }));
vi.mock('./downloadListExcel', () => ({downloadListExcel: mocks.exportExcel}));
function mount(path = '/app/listes?liste=l1') { return render(<MemoryRouter initialEntries={[path]}><ListsPage /></MemoryRouter>); }
beforeEach(() => {
  sessionStorage.setItem('contracts_fiscal_year_filter:w:u', '2025-2026');
  cleanup(); mocks.role='admin'; mocks.mobile=false; mocks.candidates=[]; mocks.error=null;
  mocks.mutate.mockReset().mockResolvedValue('new-list'); mocks.grid.mockReset().mockResolvedValue({data:[]});
  mocks.exportExcel.mockReset().mockResolvedValue(undefined);
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  mocks.lists=[{id:'l1',workspaceId:'w',durationMonths:6,visaNumber:null,sealedAt:null,version:4,createdAt:'2026-09-20T00:00:00Z',history:[],members:[
    {id:'c1',firstName:'Louvens',lastName:'Louis',nif:'111',salaryNumber:100,durationMonths:6,position:'Infirmier'},
    {id:'c2',firstName:'Ana',lastName:'Étienne',nif:'222',salaryNumber:200,durationMonths:6,position:'Médecin'}
  ]}];
});
afterEach(() => { cleanup(); sessionStorage.clear(); vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
describe('ListsPage', () => {
  it('selects the latest list on desktop and shows alphabetical members and duration totals', () => {
    mount('/app/listes');
    expect(screen.getByRole('heading',{name:'LOT-2-ÉTIENNE-Ana'})).toBeInTheDocument();
    const rows=within(screen.getByRole('table')).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('ÉTIENNE Ana'); expect(rows[2]).toHaveTextContent('LOUIS Louvens');
    expect(screen.getByText('Montant total').parentElement).toHaveTextContent('1,800.00 HTG');
    expect(screen.queryByText('Scellé')).not.toBeInTheDocument();
  });
  it('filters lists by member, visa, state and duration with accent-insensitive search', async () => {
    mocks.lists.push({...mocks.lists[0],id:'l2',durationMonths:9,visaNumber:'V-NORD',sealedAt:'2026-09-20',members:[]});
    mount('/app/listes');
    await userEvent.type(screen.getByRole('searchbox',{name:'Rechercher un lot'}),'etienne');
    expect(screen.getByRole('heading',{name:'LOT-2-ÉTIENNE-Ana'})).toBeInTheDocument();
    expect(screen.queryByRole('button',{name:/LOT-0/})).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button',{name:'Effacer la recherche'}));
    await userEvent.click(screen.getByRole('button',{name:'Filtres'}));
    await userEvent.selectOptions(screen.getByLabelText('Durée des lots'),'9');
    expect(screen.getByRole('heading',{name:'LOT-0'})).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('group',{name:'Étapes des lots'})).getByRole('button',{name:/En préparation/}));
    await userEvent.click(screen.getByRole('button',{name:'Voir 0 lot'}));
    expect(screen.getByText('Aucun résultat')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button',{name:'Réinitialiser les filtres'}));
    expect(screen.getAllByRole('button',{name:/LOT-/})).toHaveLength(2);
  });
  it('creates a list in a dialog with duration and optional visa', async () => {
    mount(); await userEvent.click(screen.getByRole('button',{name:/Nouveau lot/}));
    const dialog = screen.getByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText('Durée commune'),'9');
    await userEvent.type(within(dialog).getByLabelText('Numéro de visa'),'V-42');
    await userEvent.click(within(dialog).getByRole('button',{name:'Créer le lot'}));
    expect(mocks.mutate).toHaveBeenCalledWith({action:'create',durationMonths:9,visaNumber:'V-42'});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('requires explicit sealing confirmation with the confirmed version', async () => {
    const view=mount(); await userEvent.click(screen.getByRole('button',{name:'Sceller le lot'}));
    expect(mocks.mutate).not.toHaveBeenCalled();
    mocks.lists=[{...mocks.lists[0],version:5}];
    view.rerender(<MemoryRouter initialEntries={['/app/listes?liste=l1']}><ListsPage /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button',{name:'Confirmer'}));
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({action:'seal',listId:'l1',version:4}));
  });
  it('requires an admin reopening reason and renders the sealed badge', async () => {
    mocks.lists[0].sealedAt='2026-09-20T10:00:00Z'; mount();
    expect(screen.getByText('Scellé')).toHaveClass('list-sealed');
    expect(screen.queryByRole('button',{name:'Ajouter des contrats'})).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button',{name:'Rouvrir le lot'}));
    expect(screen.getByRole('button',{name:'Confirmer'})).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Motif de réouverture'),'Corriger le visa');
    await userEvent.click(screen.getByRole('button',{name:'Confirmer'}));
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({action:'reopen',reason:'Corriger le visa'}));
  });
  it('edits the visa in its own dialog and keeps input on failure', async () => {
    mocks.mutate.mockRejectedValueOnce(new Error('Le lot a changé.'));
    mount(); await userEvent.click(screen.getByRole('button',{name:'Modifier le visa'}));
    await userEvent.type(screen.getByLabelText('Numéro de visa'),'V-NEW');
    await userEvent.click(screen.getByRole('button',{name:'Enregistrer le visa'}));
    expect(screen.getByRole('alert')).toHaveTextContent('Le lot a changé.');
    expect(screen.getByLabelText('Numéro de visa')).toHaveValue('V-NEW');
    await userEvent.click(screen.getByRole('button',{name:'Enregistrer le visa'}));
    expect(mocks.mutate).toHaveBeenLastCalledWith({action:'visa',listId:'l1',version:4,visaNumber:'V-NEW'});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('selects only visible members while retaining previous selections, then confirms removal', async () => {
    mount();
    await userEvent.click(screen.getByLabelText('Sélectionner Louvens Louis'));
    await userEvent.type(screen.getByRole('searchbox',{name:'Rechercher dans les contrats du lot'}),'etienne');
    await userEvent.click(screen.getByLabelText('Sélectionner tous les contrats affichés'));
    expect(screen.getByRole('region',{name:'Contrats sélectionnés'})).toHaveTextContent('2 sélectionnés');
    await userEvent.click(screen.getByRole('button',{name:'Retirer'}));
    expect(mocks.mutate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button',{name:'Confirmer'}));
    expect(mocks.mutate).toHaveBeenCalledWith(expect.objectContaining({action:'assign',listId:null,contractIds:['c1','c2']}));
  });
  it('adds only unassigned contracts of matching duration and retains selection through search', async () => {
    mocks.candidates=[...mocks.lists[0].members,
      {id:'c3',lastName:'Jean',firstName:'Marie',nif:'333',durationMonths:6,position:'Infirmière',salaryNumber:100},
      {id:'c4',lastName:'Pierre',firstName:'Paul',nif:'444',durationMonths:6,position:'Médecin',salaryNumber:200},
      {id:'c5',lastName:'Excluded',firstName:'Test',nif:'555',durationMonths:9,position:'Agent',salaryNumber:100}
    ].map(contract => ({ ...contract, annee_fiscale: '2025-2026' }));
    mount(); await userEvent.click(screen.getByRole('button',{name:'Ajouter des contrats'}));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.queryByText(/Excluded/)).not.toBeInTheDocument();
    expect(dialog.queryByText('LOUIS Louvens')).not.toBeInTheDocument();
    await userEvent.type(dialog.getByRole('searchbox'),'Marie');
    await userEvent.click(dialog.getByLabelText(/Tout sélectionner/));
    await userEvent.clear(dialog.getByRole('searchbox'));
    await userEvent.type(dialog.getByRole('searchbox'),'Paul');
    await userEvent.click(dialog.getByLabelText(/Tout sélectionner/));
    await userEvent.click(dialog.getByRole('button',{name:'Ajouter 2 contrats'}));
    expect(mocks.mutate).toHaveBeenCalledWith({action:'assign',listId:'l1',version:4,contractIds:['c3','c4']});
  });
  it('matches pasted NIFs in a historical lot using explicit or inferred contract years', async () => {
    const user = userEvent.setup();
    const person = { ...mocks.lists[0].members[0], nif: '012-345-678-9' };
    mocks.candidates = [
      { ...person, id: 'newer-year', annee_fiscale: '2026-2027', createdAt: '2026-12-01T12:00:00Z' },
      { ...person, id: 'historical', annee_fiscale: '2025-2026', createdAt: '2026-10-05T12:00:00Z' },
      { ...person, id: 'inferred', nif: '111-222-333-4', createdAt: '2026-09-30T12:00:00Z' },
      { ...person, id: 'next-year-only', nif: '999-888-777-6', createdAt: '2026-10-01T12:00:00Z' },
    ];
    mount();
    await user.click(screen.getByRole('button', { name: 'Ajouter des contrats' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByLabelText('Coller une colonne de NIF'));
    await user.paste('0123456789\n1112223334\n9998887776');
    expect(dialog.getByText('NIF à mettre en attente (1)')).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Enregistrer' }));
    expect(mocks.mutate).toHaveBeenCalledWith({
      action: 'assign', listId: 'l1', version: 4, contractIds: ['historical', 'inferred'], onlyUnassigned: true, pendingNifs: ['9998887776'],
    });
  });
  it('creates a current-year lot from the historical view and opens the newly created lot', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
    const user = userEvent.setup();
    const current = { ...mocks.lists[0].members[0], id: 'current', nif: '012-345-678-9', durationMonths: 12, annee_fiscale: '2026-2027' };
    mocks.candidates = [
      { ...current, id: 'historical', annee_fiscale: '2025-2026', createdAt: '2026-12-07T12:00:00Z' },
      { ...current, createdAt: '2026-10-01T12:00:00Z' },
    ];
    mocks.mutate.mockImplementationOnce(async () => {
      mocks.lists = [...mocks.lists, {
        ...mocks.lists[0], id: 'new-list', durationMonths: 12, createdAt: new Date().toISOString(), members: [current],
      }];
      return 'new-list';
    });
    mount();
    expect(screen.getByRole('heading', { name: 'LOT-2-ÉTIENNE-Ana' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Nouveau lot' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByLabelText('Coller une colonne de NIF'));
    await user.paste('0123456789');
    await user.click(dialog.getByRole('button', { name: 'Créer le lot' }));
    expect(mocks.mutate).toHaveBeenCalledWith({
      action: 'create', durationMonths: 12, visaNumber: '', contractIds: ['current'], onlyUnassigned: true,
    });
    expect(screen.getByRole('heading', { name: 'LOT-1-LOUIS-Louvens' })).toBeInTheDocument();
    expect(sessionStorage.getItem('contracts_fiscal_year_filter:w:u')).toBeNull();
  });
  it('keeps readers read-only according to their existing permissions', () => {
    mocks.role='reader'; mount();
    expect(screen.queryByRole('button',{name:/Nouveau lot|Ajouter des contrats|Modifier le visa|Exporter en Excel|Sceller le lot/})).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
  it('explains pending NIFs in read-only lots using only active contracts of the lot’s year and workspace', async () => {
    mocks.role = 'reader';
    const nif = '012345678';
    const person = { ...mocks.lists[0].members[0], workspaceId: 'w', nif: '012-345-678', createdAt: '2026-06-01' };
    mocks.lists[0].pendingNifs = [nif, '0012345678'];
    mocks.candidates = [
      { ...person, id: 'deleted', deletedAt: '2026-06-02' },
      { ...person, id: 'other', workspaceId: 'elsewhere' },
      { ...person, id: 'past', annee_fiscale: '2024-2025', durationMonths: 12 },
      { ...person, id: 'long', durationMonths: 9 },
      { ...person, id: 'short', durationMonths: 3 },
    ];
    mount();
    await userEvent.click(screen.getByText('NIF en attente (2)'));
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Durée incompatible (3 ou 9 mois au lieu de 6 mois)');
    expect(rows[1]).toHaveTextContent('Aucun contrat trouvé pour ce NIF');
    expect(screen.queryByRole('button', { name: /Ajouter au lot|Retirer le NIF/ })).not.toBeInTheDocument();
  });
  it('keeps a compatible contract pending while the lot is sealed', async () => {
    mocks.lists[0].sealedAt = '2026-09-25';
    mocks.lists[0].pendingNifs = ['0123456789'];
    mocks.candidates = [{ ...mocks.lists[0].members[0], id: 'free', workspaceId: 'w', nif: null,
      applicantId: '012-345-678-9', createdAt: '2026-09-15' }];
    mount();
    await userEvent.click(screen.getByText('NIF en attente (1)'));
    expect(screen.getByRole('listitem')).toHaveTextContent('Contrat disponible, lot scellé');
    expect(screen.queryByRole('button', { name: /Ajouter au lot|Retirer le NIF/ })).not.toBeInTheDocument();
  });
  it('proposes the latest free contract even when a newer one is already in another lot', async () => {
    const nif = '0123456789';
    const person = { ...mocks.lists[0].members[0], workspaceId: 'w', nif, id: 'assigned' };
    mocks.lists.push({ ...mocks.lists[0], id: 'other', members: [person] });
    mocks.lists[0].pendingNifs = [nif];
    mocks.candidates = [
      { ...person, createdAt: '2026-09-23' },
      { ...person, id: 'older', createdAt: '2026-09-21' },
      { ...person, id: 'latest', firstName: 'Marc', createdAt: '2026-09-22' },
    ];
    mount();
    await userEvent.click(screen.getByText('NIF en attente (1)'));
    const row = screen.getByRole('listitem');
    expect(row).toHaveTextContent('Marc LOUIS');
    expect(row).toHaveTextContent('Contrat disponible, ajout à confirmer');
    expect(within(row).getByRole('button', { name: 'Ajouter au lot' })).toBeEnabled();
  });
  it('keeps lots read-only on mobile, including for administrators', async () => {
    mocks.mobile=true; mount('/app/listes');
    expect(document.querySelector('.lot-magnet-controls, .lists-grip')).toBeNull();
    expect(screen.queryByRole('heading',{name:'LOT-2-ÉTIENNE-Ana'})).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button',{name:/LOT-2-ÉTIENNE-Ana/}));
    expect(screen.getByRole('heading',{name:'LOT-2-ÉTIENNE-Ana'})).toBeInTheDocument();
    expect(screen.queryByRole('button',{name:/Nouveau lot|Ajouter des contrats|Modifier le visa|Sceller le lot|Retirer|Changer de lot/})).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument(); expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button',{name:'Exporter en Excel'})).not.toBeInTheDocument();
    expect(mocks.exportExcel).not.toHaveBeenCalled();
    expect(mocks.mutate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button',{name:'Tous les lots'}));
    expect(screen.queryByRole('heading',{name:'LOT-2-ÉTIENNE-Ana'})).not.toBeInTheDocument();
  });
  it('removes management dialogs when switching to mobile and hides reopening and deletion', async () => {
    const view=mount(); await userEvent.click(screen.getByRole('button',{name:'Modifier le visa'}));
    mocks.mobile=true;
    view.rerender(<MemoryRouter initialEntries={['/app/listes?liste=l1']}><ListsPage /></MemoryRouter>);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    mocks.lists=[{...mocks.lists[0],sealedAt:'2026-09-20'}];
    view.rerender(<MemoryRouter initialEntries={['/app/listes?liste=l1']}><ListsPage /></MemoryRouter>);
    expect(screen.queryByRole('button',{name:'Rouvrir le lot'})).not.toBeInTheDocument();
    mocks.lists=[{...mocks.lists[0],sealedAt:null,members:[]}];
    view.rerender(<MemoryRouter initialEntries={['/app/listes?liste=l1']}><ListsPage /></MemoryRouter>);
    expect(screen.queryByRole('button',{name:'Supprimer le lot vide'})).not.toBeInTheDocument();
  });
  it('exports sealed lists without reopening and leaves export disabled for empty lists', async () => {
    mocks.lists[0].sealedAt='2026-09-20T10:00:00Z'; const view=mount();
    await userEvent.click(screen.getByRole('button',{name:'Exporter en Excel'}));
    expect(mocks.exportExcel).toHaveBeenCalledOnce(); expect(mocks.mutate).not.toHaveBeenCalled();
    mocks.lists=[{...mocks.lists[0],members:[]}];
    view.rerender(<MemoryRouter initialEntries={['/app/listes?liste=l1']}><ListsPage /></MemoryRouter>);
    expect(screen.getByRole('button',{name:'Exporter en Excel'})).toBeDisabled();
  });
  it('exports from the cached grid without waiting for a server refresh and allows retries', async () => {
    mocks.grid.mockImplementationOnce(() => new Promise(() => {}));
    mount(); await userEvent.click(screen.getByRole('button',{name:'Exporter en Excel'}));
    expect(mocks.grid).not.toHaveBeenCalled();
    expect(mocks.exportExcel).toHaveBeenCalledOnce();
    mocks.exportExcel.mockRejectedValueOnce(new Error('Le lot a changé pendant l’export.'));
    await userEvent.click(screen.getByRole('button',{name:'Exporter en Excel'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Le lot a changé pendant l’export.');
    await userEvent.click(screen.getByRole('button',{name:'Exporter en Excel'}));
    expect(mocks.exportExcel).toHaveBeenCalledTimes(3); expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('uses the available reference data for offline export', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false); mount();
    await userEvent.click(screen.getByRole('button',{name:'Exporter en Excel'}));
    expect(mocks.grid).not.toHaveBeenCalled(); expect(mocks.exportExcel).toHaveBeenCalledWith(expect.any(Function), []);
  });
});
