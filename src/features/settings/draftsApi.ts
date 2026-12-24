import { isSupabaseRestricted } from "../../data/supabase/serviceRestriction";
import { SYNC_INTERVAL_MS } from "../../lib/syncInterval";
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useAuth } from '../auth/auth';
import { getSupabaseClient } from '../../data/supabase/supabaseClient';
import { sqliteApiRequest } from '../../data/local/sqliteApiClient';
import { validateDraft, type DraftCommand, type DraftRegistry } from '../../lib/drafts';
import { cacheDrafts, readDraftsCache, usesLegacySupabaseDrafts } from './draftsCache';

export function useDrafts() {
  const { user, can, isLocked } = useAuth();
  const client = useQueryClient();
  const remote = (import.meta.env.VITE_DATA_PROVIDER ?? 'local') === 'supabase';
  const readOnly = usesLegacySupabaseDrafts();
  const queryKey = [readOnly ? 'legacy-contract-drafts' : 'contract-drafts', user?.id ?? ''];
  const query = useQuery<DraftRegistry>({
    queryKey, enabled: Boolean(user) && !isLocked && !readOnly,
    initialData: readDraftsCache, initialDataUpdatedAt: 0,
    staleTime: remote ? SYNC_INTERVAL_MS : 10_000, refetchInterval: remote ? SYNC_INTERVAL_MS : 30_000,
    refetchOnReconnect: 'always', refetchOnWindowFocus: remote ? true : 'always',
    queryFn: async ({ signal }) => {
      const local = readDraftsCache();
      if ((!navigator.onLine || (remote && isSupabaseRestricted())) && local) return local;
      let registry: DraftRegistry;
      if (!remote) registry = await sqliteApiRequest<DraftRegistry>('/drafts');
      else {
        if (!user?.taskSessionToken) throw new Error('Session utilisateur indisponible.');
        const { data, error } = await getSupabaseClient().rpc('read_contract_drafts', { p_session_token: user.taskSessionToken });
        if (error && local && isSupabaseRestricted()) return local;
        if (error) throw error;
        registry = data as unknown as DraftRegistry;
      }
      if (!registry?.drafts?.some(d => d.id === registry.currentDraftId)) throw new Error('Liste des drafts indisponible.');
      if (signal.aborted) return readDraftsCache() ?? registry;
      cacheDrafts(registry);
      return registry;
    }
  });
  useEffect(() => {
    const refresh = () => {
      const registry = readDraftsCache();
      if (registry) client.setQueryData(queryKey, registry);
    };
    window.addEventListener('storage', refresh);
    window.addEventListener('drafts-changed', refresh);
    return () => { window.removeEventListener('storage', refresh); window.removeEventListener('drafts-changed', refresh); };
  }, [client, user?.id]);
  const mutation = useMutation({
    onMutate: () => client.cancelQueries({ queryKey }),
    networkMode: 'always',
    mutationFn: async (input: DraftCommand) => {
      if (readOnly) throw new Error('Le modèle de référence est en lecture seule.');
      if (!can('settings.manage')) throw new Error('Modification réservée aux administrateurs.');
      if (input.action === 'add') input = { ...input, draft: validateDraft(input.draft) };
      if (!remote) return sqliteApiRequest<DraftRegistry>('/drafts', { method: 'POST', body: input });
      if (!navigator.onLine) throw new Error('Connectez-vous pour enregistrer ou sélectionner un draft.');
      if (!user?.taskSessionToken) throw new Error('Session utilisateur indisponible.');
      const { data, error } = await getSupabaseClient().rpc('manage_contract_drafts', { p_session_token: user.taskSessionToken, p_input: input });
      if (error) throw error;
      return data as unknown as DraftRegistry;
    },
    onSuccess: registry => {
      cacheDrafts(registry);
      client.setQueryData(queryKey, registry);
      void client.invalidateQueries({ queryKey: ['contract-drafts'] });
    }
  });
  return { ...query, registry: query.data, save: mutation.mutateAsync, saving: mutation.isPending, readOnly };
}
