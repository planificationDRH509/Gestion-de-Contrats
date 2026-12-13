import 'fake-indexeddb/auto';
import { createElement, type PropsWithChildren } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Contract } from '../../data/types';
import type { AuthUser } from '../auth/auth';
import { manageAttachments } from './attachmentsRepository';
import { invalidateAttachmentPresence, useAttachmentPresence } from './attachmentPresence';

const provider = vi.hoisted(() => ({ remote: false, rpc: vi.fn() }));
vi.mock('../../data/supabase/supabaseClient', () => ({ getSupabaseClient: () => ({ rpc: provider.rpc }) }));
vi.mock('./attachmentsRepository', async importOriginal => ({
  ...await importOriginal<typeof import('./attachmentsRepository')>(),
  get remoteAttachments() { return provider.remote; }
}));
vi.hoisted(() => { vi.stubEnv('VITE_DATA_PROVIDER', 'local'); });

const user = { id: 'agent', role: 'agent', workspaceId: 'w', taskSessionToken: 'token' } as AuthUser;
const contract = (id: string, applicantId: string | null, nif: string | null) =>
  ({ id, workspaceId: 'w', applicantId, nif }) as Contract;
let client: QueryClient;
const wrapper = ({ children }: PropsWithChildren) => createElement(QueryClientProvider, { client }, children);
beforeEach(() => {
  client = new QueryClient();
  provider.remote = false;
  provider.rpc.mockReset();
});
afterEach(() => { cleanup(); client.clear(); });

it('checks local files, links and paths by applicant across periods and refreshes after a last deletion', async () => {
  const a = contract('first', 'person-a', 'nif-a');
  const b = contract('second', 'person-b', 'nif-b');
  const c = contract('third', null, 'nif-c');
  const rows = [a, b, c, { ...a, id: 'later', annee_fiscale: '2027-2028' }, contract('none', null, null),
    { ...a, id: 'outside', workspaceId: 'other' }];
  await manageAttachments(user, a, 'add', { id: 'f', kind: 'file', name: 'a.pdf', content: 'SGVsbG8=' });
  await manageAttachments(user, b, 'add', { id: 'l', kind: 'link', name: 'b', location: 'https://example.com' });
  await manageAttachments(user, c, 'add', { id: 'p', kind: 'path', name: 'c', location: '/archive' });
  const { result } = renderHook(() => useAttachmentPresence(user, rows), { wrapper });
  await waitFor(() => expect(result.current.data).toEqual(new Set(['first', 'later', 'second', 'third'])));
  await manageAttachments(user, a, 'delete', { id: 'f' });
  await act(() => invalidateAttachmentPresence(client, 'w'));
  await waitFor(() => expect(result.current.data).toEqual(new Set(['second', 'third'])));
  expect(provider.rpc).not.toHaveBeenCalled();
});

it('does no work while disabled, then uses one scoped RPC for distinct remote NIFs', async () => {
  provider.remote = true;
  provider.rpc.mockResolvedValue({ data: ['nif'], error: null });
  const { result, rerender } = renderHook((rows: Contract[] | undefined) => useAttachmentPresence(user, rows),
    { wrapper, initialProps: undefined as Contract[] | undefined });
  expect(result.current.fetchStatus).toBe('idle');
  expect(provider.rpc).not.toHaveBeenCalled();
  rerender([contract('c1', 'local', ' nif '), contract('c2', 'other', 'nif'), contract('c3', 'fallback', null)]);
  await waitFor(() => expect(result.current.data).toEqual(new Set(['c1', 'c2'])));
  expect(provider.rpc).toHaveBeenCalledWith('identification_attachment_presence', {
    p_session_token: 'token', p_workspace_id: 'w', p_person_ids: ['fallback', 'nif']
  });
  rerender([contract('c4', 'local', 'nif'), contract('c5', 'fallback', null)]);
  expect(result.current.data).toEqual(new Set(['c4']));
  expect(provider.rpc).toHaveBeenCalledTimes(1);
});

it('uses a bounded, metadata-only fallback on older databases', async () => {
  provider.remote = true;
  let active = 0, peak = 0;
  provider.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } })
    .mockImplementation(async (name, args) => {
      expect(name).toBe('manage_identification_attachments');
      expect(args.p_action).toBe('list');
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return { data: args.p_person_id === '5' ? [{ kind: 'path' }] : [], error: null };
    });
  const rows = Array.from({ length: 10 }, (_, i) => contract('c' + i, null, String(i)));
  rows.push(contract('another', null, '5'));
  const { result } = renderHook(() => useAttachmentPresence(user, rows), { wrapper });
  await waitFor(() => expect(result.current.data).toEqual(new Set(['c5', 'another'])));
  expect(peak).toBeLessThanOrEqual(4);
  expect(provider.rpc).toHaveBeenCalledTimes(11);
});

it.each([false, true])('fails the entire index on a read error (legacy RPC %s)', async legacy => {
  provider.remote = true;
  if (legacy) provider.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } });
  provider.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'Accès refusé' } });
  const rows = [contract('id', null, 'nif')];
  const { result } = renderHook(() => useAttachmentPresence(user, rows), { wrapper });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
  expect(result.current.error?.message).toBe('Accès refusé');
  expect(provider.rpc).toHaveBeenCalledTimes(legacy ? 2 : 1);
});
