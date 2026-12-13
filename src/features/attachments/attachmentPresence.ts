import { useCallback, useMemo } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { get, keys } from 'idb-keyval';
import type { Contract } from '../../data/types';
import { getSupabaseClient } from '../../data/supabase/supabaseClient';
import type { AuthUser } from '../auth/auth';
import { attachmentPersonId, remoteAttachments } from './attachmentsRepository';

const presenceKey = 'attachment-presence';
const invalidIndex = 'Impossible de vérifier les pièces jointes.';

async function localPresence(workspace: string, people: string[], signal: AbortSignal) {
  const stored = new Set(await keys());
  const present: string[] = [];
  for (const id of people) {
    const key = `person-attachments:${workspace}:${id}`;
    if (!stored.has(key)) continue;
    signal.throwIfAborted();
    // Deleting the last file leaves an empty array. Read only matching keys,
    // one at a time so large legacy file bodies are never loaded in bulk.
    const items = await get<unknown>(key);
    if (!Array.isArray(items)) throw new Error(invalidIndex);
    if (items.length) present.push(id);
  }
  return present;
}

async function remotePresence(user: AuthUser, people: string[], signal: AbortSignal) {
  if (!navigator.onLine) throw new Error('Connectez-vous pour accéder aux pièces jointes.');
  const token = user.taskSessionToken;
  if (!token) throw new Error('Reconnectez-vous pour accéder aux pièces jointes.');
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('identification_attachment_presence', {
    p_session_token: token, p_workspace_id: user.workspaceId, p_person_ids: people
  });
  if (!error) {
    if (!Array.isArray(data) || data.some(id => typeof id !== 'string')) throw new Error(invalidIndex);
    return data;
  }
  if (error.code !== 'PGRST202' && error.code !== '42883') throw new Error(error.message);

  // Older databases can only list one person's metadata per call.
  const present: string[] = [];
  for (let i = 0; i < people.length; i += 4) {
    signal.throwIfAborted();
    await Promise.all(people.slice(i, i + 4).map(async id => {
      const result = await client.rpc('manage_identification_attachments', {
        p_session_token: token, p_person_id: id, p_action: 'list'
      });
      if (result.error) throw new Error(result.error.message);
      if (!Array.isArray(result.data)) throw new Error(invalidIndex);
      if (result.data.length) present.push(id);
    }));
  }
  return present;
}

export function useAttachmentPresence(user: AuthUser | null, contracts: Contract[] | undefined) {
  const workspace = user?.workspaceId;
  const byPerson = useMemo(() => {
    const index = new Map<string, string[]>();
    for (const contract of contracts ?? []) {
      if (contract.workspaceId !== workspace || !(contract.applicantId?.trim() || contract.nif?.trim())) continue;
      const id = (remoteAttachments && contract.nif?.trim()) || attachmentPersonId(contract);
      const ids = index.get(id);
      if (ids) ids.push(contract.id);
      else index.set(id, [contract.id]);
    }
    return index;
  }, [contracts, workspace]);
  const people = useMemo(() => [...byPerson.keys()].sort(), [byPerson]);
  // Only the serializable person index is cached. Re-project it for each scope.
  const select = useCallback((present: string[]) =>
    new Set(present.flatMap(id => byPerson.get(id) ?? [])), [byPerson]);
  return useQuery({
    queryKey: [presenceKey, workspace, user?.id, remoteAttachments, contracts && people],
    enabled: !!user && contracts !== undefined,
    retry: false,
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    networkMode: 'always',
    queryFn: async ({ signal }) => {
      if (!user || !people.length) return [];
      return remoteAttachments ? remotePresence(user, people, signal) : localPresence(user.workspaceId, people, signal);
    },
    select
  });
}

export async function invalidateAttachmentPresence(client: QueryClient, workspace: string) {
  const filter = { queryKey: [presenceKey, workspace] };
  await client.cancelQueries(filter);
  await client.invalidateQueries(filter);
}
