import { expect, test } from '@playwright/test';

test('retains a legacy draft across reload and saves progress even when localStorage is full', async ({ page }) => {
  await page.goto('http://127.0.0.1:5179');
  const ids = await page.evaluate(async () => {
    const modulePath = '/src/features/contracts/contractImport.ts';
    const { buildImportEditableRows, parsePastedContractTable, inferImportMapping } = await import(/* @vite-ignore */ modulePath);
    const source = 'NIF\tNom\tPrénom\tSexe\tSalaire\tPoste\tAffectation\n1234567890\tLouis\tJean\tHomme\t30000\tAgent\tMSPP';
    const table = parsePastedContractTable(source);
    const mapping = inferImportMapping(table.headers);
    const editableRows = buildImportEditableRows(table, mapping);
    localStorage.setItem('contract_import_draft:storage-test:user', JSON.stringify({
      clipboardText: source, mapping, editableRows, selectedRowIds: [editableRows[0].id], bulkField: 'assignment', bulkValue: '',
      selectedDossierId: '', responsibleUserId: 'user', batchId: 'legacy-batch', updatedAt: '2026-12-08'
    }));
    return { rowId: editableRows[0].id, contractId: editableRows[0].contractId };
  });
  await page.reload();
  const migrated = await page.evaluate(async () => {
    const path = '/src/features/contracts/contractImportDraft.ts';
    const { loadContractImportDraft } = await import(/* @vite-ignore */ path);
    return loadContractImportDraft('storage-test', 'user');
  });
  expect(migrated.editableRows[0].contractId).toBe(ids.contractId);
  expect(await page.evaluate(() => localStorage.getItem('contract_import_draft:storage-test:user'))).toBeNull();
  const saved = await page.evaluate(async () => {
    // Fill only disposable test data after startup; no application records are removed.
    let index = 0;
    try { while (index < 1000) localStorage.setItem(`quota-fixture-${index++}`, 'x'.repeat(32_768)); } catch { /* Expected quota. */ }
    const path = '/src/features/contracts/contractImportDraft.ts';
    const { loadContractImportDraft, saveContractImportRow } = await import(/* @vite-ignore */ path);
    const draft = await loadContractImportDraft('storage-test', 'user');
    await saveContractImportRow('storage-test', 'user', 'legacy-batch', { ...draft.editableRows[0], importedContractId: 'saved-contract' });
    return loadContractImportDraft('storage-test', 'user');
  });
  expect(saved.editableRows[0].importedContractId).toBe('saved-contract');
  // Reopen from durable storage rather than relying on a module's in-memory state.
  await page.reload();
  const reopened = await page.evaluate(async () => {
    const path = '/src/features/contracts/contractImportDraft.ts';
    const { loadContractImportDraft } = await import(/* @vite-ignore */ path);
    return loadContractImportDraft('storage-test', 'user');
  });
  expect(reopened.editableRows[0].importedContractId).toBe('saved-contract');
});

test('rolls back a failed migration transaction and leaves the legacy source available for retry', async ({ page }) => {
  await page.goto('http://127.0.0.1:5179');
  const result = await page.evaluate(async () => {
    const path = '/src/features/contracts/contractImportDraft.ts';
    const { loadContractImportDraft } = await import(/* @vite-ignore */ path);
    const key = 'contract_import_draft:storage-test:user';
    const source = JSON.stringify({ clipboardText: 'source', editableRows: [{ id: 'row', firstName: 'Jean' }], mapping: [], selectedRowIds: [], batchId: 'batch' });
    localStorage.setItem(key, source);
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, recordKey) {
      if (recordKey === `${key}:row:row`) throw new DOMException('Quota', 'QuotaExceededError');
      return put.call(this, value, recordKey);
    };
    let failure = '';
    try { await loadContractImportDraft('storage-test', 'user'); } catch (error) { failure = String(error); }
    finally { IDBObjectStore.prototype.put = put; }
    const sourcePreserved = localStorage.getItem(key) === source;
    const restored = await loadContractImportDraft('storage-test', 'user');
    return { failure, sourcePreserved, restored };
  });
  expect(result.failure).toContain('insuffisant');
  expect(result.sourcePreserved).toBe(true);
  expect(result.restored.editableRows[0].firstName).toBe('Jean');
});

test('imports successive 1501 and 5000-row batches with durable row receipts and bounded writes', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('http://127.0.0.1:5179');
  const result = await page.evaluate(async () => {
    const corePath = '/src/features/contracts/contractImport.ts';
    const draftPath = '/src/features/contracts/contractImportDraft.ts';
    const runPath = '/src/features/contracts/contractImportRun.ts';
    const batchPath = '/src/features/contracts/contractImportBatch.ts';
    const core = await import(/* @vite-ignore */ corePath);
    const drafts = await import(/* @vite-ignore */ draftPath);
    const { runContractImport } = await import(/* @vite-ignore */ runPath);
    const { loadImportBatches } = await import(/* @vite-ignore */ batchPath);
    const contracts = new Map();
    const applicants = new Map();
    let creates = 0;
    const provider = {
      applicants: {
        findManyByNifOrNinu: async () => [...applicants.values()],
        upsert: async (input: any) => {
          const applicant = { ...input, id: input.id || input.nif, createdAt: '2026-12-08', updatedAt: '2026-12-08' };
          applicants.set(applicant.id, applicant); return applicant;
        }
      },
      contracts: {
        list: async () => ({ items: [...contracts.values()], total: contracts.size }),
        getByIds: async (ids: string[]) => ids.flatMap(id => contracts.has(id) ? [contracts.get(id)] : []),
        getById: async (id: string) => contracts.get(id) ?? null,
        create: async (input: any) => {
          if (contracts.has(input.id)) throw new Error('Duplicate create');
          creates++;
          const contract = { ...input, createdAt: '2026-12-08', updatedAt: '2026-12-08' };
          contracts.set(contract.id, contract); return contract;
        }
      },
      dossiers: { getById: async (id: string) => ({ id, workspaceId: 'volume-test' }) }
    };
    let maxWrite = 0;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, key) {
      if (value?.ciphertext && typeof key === 'string') maxWrite = Math.max(maxWrite, value.ciphertext.byteLength);
      return put.call(this, value, key);
    };
    const batches = [];
    try {
      for (const count of [1501, 5000]) {
        const offset = contracts.size;
        const source = 'NIF\tNom\tPrénom\tSexe\tSalaire\tPoste\tAffectation\n' + Array.from({ length: count }, (_, i) => `${2000000000 + offset + i}\tLouis\tJean\tHomme\t30000\tAgent\tMSPP`).join('\n');
        const table = core.parsePastedContractTable(source);
        const mapping = core.inferImportMapping(table.headers);
        const rows = core.buildImportEditableRows(table, mapping).map((row: any) => ({ ...row, commentaire: 'Observation '.repeat(50) }));
        const batchId = `volume-${count}`;
        const revision = await drafts.saveContractImportDraft('volume-test', 'user', {
          clipboardText: source, mapping, editableRows: rows, selectedRowIds: rows.map((row: any) => row.id), bulkField: 'assignment', bulkValue: '', selectedDossierId: 'folder', responsibleUserId: 'user', fiscalYear: '2026-2027', batchId
        });
        const byId = new Map(rows.map((row: any) => [row.contractId, row]));
        maxWrite = 0;
        const started = performance.now();
        const imported = await runContractImport(provider, {
          workspaceId: 'volume-test', userId: 'user', batchId, dossierId: 'folder', responsibleUserId: 'user', fiscalYear: '2026-2027',
          rows: core.validateImportEditableRows(rows).map((row: any) => row.values),
          onRowResult: async ({ contractId, contract }: any) => {
            await drafts.saveContractImportRow('volume-test', 'user', batchId, { ...byId.get(contractId) as object, importedContractId: contract?.id }, { revision, confirmContractId: contractId });
          }
        });
        const restored = await drafts.loadContractImportDraft('volume-test', 'user');
        batches.push({ count, imported: imported.contracts.length, failures: imported.failures, interrupted: imported.interrupted, maxWrite, allReceipts: restored.editableRows.every((row: any) => row.importedContractId), ms: Math.round(performance.now() - started) });
      }
      return { batches, creates, total: contracts.size, history: (await loadImportBatches('volume-test', 'user')).map((batch: any) => batch.entries.length).sort(), legacyKeys: Object.keys(localStorage).filter(key => key.startsWith('contract_import_')) };
    } finally { IDBObjectStore.prototype.put = put; }
  });
  for (const batch of result.batches) {
    expect(batch.imported).toBe(batch.count);
    expect(batch.failures).toEqual([]);
    expect(batch.interrupted).toBeUndefined();
    expect(batch.allReceipts).toBe(true);
    expect(batch.maxWrite).toBeLessThan(10_000);
    console.info(`Chrome import fixture ${batch.count}: ${batch.ms} ms`);
  }
  expect(result.total).toBe(6501);
  expect(result.creates).toBe(6501);
  expect(result.history).toEqual([1501, 5000]);
  expect(result.legacyKeys).toEqual([]);
});
