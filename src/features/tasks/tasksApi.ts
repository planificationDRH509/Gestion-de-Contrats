import { isSupabaseRestricted } from "../../data/supabase/serviceRestriction";
import { SYNC_INTERVAL_MS } from "../../lib/syncInterval";
import { flushPrivateTaskOutbox } from "./privateTaskSync";
import type { ChecklistChange } from "./taskChecklist";
import {
  useMutation,
  useQuery,
  useQueryClient
} from "@tanstack/react-query";
import type {
  Contract,
  PersonalTask,
  TaskRecipient,
  TaskStatus
} from "../../data/types";
import { getSupabaseClient } from "../../data/supabase/supabaseClient";
import { getDataProvider } from "../../data/dataProvider";
import { readCachedContracts } from "../../data/local/localContractRepository";
import { isOfflineFailure } from "../../data/local/offlineStore";
import { useAuth } from "../auth/auth";
import {
  queueOfflineTaskCreation,
  queueOfflineChecklistChange,
  queueOfflineTaskEdit,
  queueOfflineTaskDeletion,
  queueOfflineTaskStatus,
  readCachedPrivateTasks,
  readCachedTaskRecipients,
  replaceCachedPrivateTasks,
  replaceCachedTaskRecipients
} from "./privateTaskOffline";

export type TaskContractSuggestion = {
  id: string;
  nif: string;
  personName: string;
  position: string;
  fiscalYear: string | null;
};

type PrivateTaskRow = {
  kind?: "task" | "note";
  notes?: string;
  id: string;
  content: string;
  status?: string;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  created_by: string;
  created_by_name: string;
  created_by_username: string;
};

const provider = getDataProvider();

function requireTaskToken(token: string | undefined) {
  if (!token) {
    throw new Error("TASK_SESSION_REQUIRED");
  }
  return token;
}

function requireTaskUser(
  user:
    | {
        id: string;
        name: string;
        username: string;
        taskSessionToken?: string;
      }
    | null
) {
  if (!user) throw new Error("TASK_SESSION_REQUIRED");
  return {
    ...user,
    taskSessionToken: requireTaskToken(user.taskSessionToken)
  };
}

function notifyTaskQueued() {
  window.dispatchEvent(new Event("contribution-private-task-queued"));
}

function isOffline() {
  return typeof navigator !== "undefined" && (!navigator.onLine || isSupabaseRestricted());
}

function mapTask(row: PrivateTaskRow): PersonalTask {
  const status: TaskStatus =
    row.status === "in_progress" || row.status === "done" || row.status === "todo"
      ? row.status
      : row.completed
        ? "done"
        : "todo";

  return {
    id: row.id,
    content: row.content,
    notes: row.notes ?? "",
    kind: row.kind ?? "task",
    status,
    completed: status === "done",
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdByUsername: row.created_by_username
  };
}

function mapContractSuggestion(contract: Contract): TaskContractSuggestion | null {
  const nif = contract.nif?.trim() || contract.applicantId?.trim() || "";
  if (!nif) return null;
  return {
    id: contract.id,
    nif,
    personName: `${contract.firstName} ${contract.lastName}`.trim(),
    position: contract.position,
    fiscalYear: contract.annee_fiscale ?? null
  };
}

async function fetchRemoteTasks(sessionToken: string) {
  const { data, error } = await getSupabaseClient().rpc(
    "list_private_tasks",
    { p_session_token: sessionToken }
  );
  if (error) throw error;
  return ((data ?? []) as PrivateTaskRow[]).map(mapTask);
}

export function getTaskErrorMessage(error: unknown) {
  const message = error instanceof Error
    ? error.message
    : String((error as { message?: unknown } | null)?.message ?? error ?? "");

  if (/TASK_SESSION_(INVALID|REQUIRED)/.test(message)) {
    return "Votre session privée a expiré. Déconnectez-vous puis reconnectez-vous.";
  }
  if (/Could not find the function|PGRST202|create_private_task/i.test(message)) {
    return "La liste de tâches n’est pas encore activée dans Supabase.";
  }
  if (/TASK_RECIPIENT_NOT_FOUND/.test(message)) {
    return "Ce compte n’est plus disponible.";
  }
  if (/TASK_STATUS_INVALID/.test(message)) {
    return "L’étape de la tâche n’est pas valide.";
  }
  return message || "Une erreur inattendue est survenue.";
}

export function usePrivateTasks() {
  const { user, isLocked } = useAuth();
  const queryClient = useQueryClient();

  return useQuery({
    networkMode: "always",
    queryKey: ["private_tasks", user?.id],
    queryFn: async ({ signal }) => {
      const currentUser = requireTaskUser(user);
      const cachedTasks = await readCachedPrivateTasks(
        currentUser.id,
        currentUser.taskSessionToken
      );
      if (signal.aborted) return cachedTasks;
      queryClient.setQueryData(["private_tasks", currentUser.id], cachedTasks);
      if (isOffline()) return cachedTasks;

      try {
        let syncError: unknown;
        try { await flushPrivateTaskOutbox(currentUser); }
        catch (error) {
          if (isOfflineFailure(error) || isOffline()) throw error;
          syncError = error;
        }
        const remoteTasks = await fetchRemoteTasks(currentUser.taskSessionToken);
        if (signal.aborted) return readCachedPrivateTasks(currentUser.id, currentUser.taskSessionToken);
        await replaceCachedPrivateTasks(
          currentUser.id,
          currentUser.taskSessionToken,
          remoteTasks
        );
        const tasks = await readCachedPrivateTasks(currentUser.id, currentUser.taskSessionToken);
        if (syncError !== undefined) {
          // Refresh independent tasks while still surfacing the rejected edit.
          queryClient.setQueryData(["private_tasks", currentUser.id], tasks);
          throw syncError;
        }
        return tasks;
      } catch (error) {
        if (isOfflineFailure(error) || isOffline()) return readCachedPrivateTasks(currentUser.id, currentUser.taskSessionToken);
        throw error;
      }
    },
    enabled: !isLocked && Boolean(user?.id && user.taskSessionToken),
    staleTime: SYNC_INTERVAL_MS,
    refetchInterval: isOffline() ? false : SYNC_INTERVAL_MS,
    refetchOnMount: true,
    refetchOnReconnect: "always",
    refetchOnWindowFocus: true
  });
}

export function useTaskRecipients() {
  const { user, isLocked } = useAuth();
  const queryClient = useQueryClient();

  return useQuery({
    networkMode: "always",
    queryKey: ["task_recipients", user?.id],
    queryFn: async ({ signal }) => {
      const currentUser = requireTaskUser(user);
      const cachedRecipients = await readCachedTaskRecipients(
        currentUser.id,
        currentUser.taskSessionToken
      );
      if (signal.aborted) return cachedRecipients;
      queryClient.setQueryData(["task_recipients", currentUser.id], cachedRecipients);
      if (isOffline()) return cachedRecipients;

      try {
        const { data, error } = await getSupabaseClient().rpc(
          "list_task_recipients",
          { p_session_token: currentUser.taskSessionToken }
        );
        if (error) throw error;
        if (signal.aborted) return readCachedTaskRecipients(currentUser.id, currentUser.taskSessionToken);
        const recipients = (data ?? []).map((row) => ({
          id: row.id,
          username: row.username,
          fullName: row.full_name
        })) satisfies TaskRecipient[];
        await replaceCachedTaskRecipients(
          currentUser.id,
          currentUser.taskSessionToken,
          recipients
        );
        return recipients;
      } catch (error) {
        if (isOfflineFailure(error) || isOffline()) return readCachedTaskRecipients(currentUser.id, currentUser.taskSessionToken);
        throw error;
      }
    },
    enabled: !isLocked && Boolean(user?.id && user.taskSessionToken),
    staleTime: 60_000,
    refetchOnReconnect: "always"
  });
}

export function useTaskContractSuggestions(query: string | null) {
  const { user } = useAuth();
  const params = {
    workspaceId: user?.workspaceId ?? "",
    query: query ?? "",
    sort: "createdAt_desc" as const,
    page: 1,
    pageSize: 8
  };

  return useQuery({
    networkMode: "always",
    queryKey: ["task_contract_suggestions", user?.workspaceId, query],
    queryFn: async () => {
      const cached = readCachedContracts(params).items
        .map(mapContractSuggestion)
        .filter((item): item is TaskContractSuggestion => Boolean(item));
      if (isOffline()) return cached;

      try {
        const result = await provider.contracts.list(params);
        return result.items
          .map(mapContractSuggestion)
          .filter((item): item is TaskContractSuggestion => Boolean(item));
      } catch (error) {
        if (isOfflineFailure(error) || cached.length > 0) return cached;
        throw error;
      }
    },
    enabled: query !== null && Boolean(user?.workspaceId),
    initialData: query !== null && user?.workspaceId
      ? () =>
          readCachedContracts(params).items
            .map(mapContractSuggestion)
            .filter((item): item is TaskContractSuggestion => Boolean(item))
      : undefined,
    initialDataUpdatedAt: 0,
    staleTime: 30_000,
    refetchOnReconnect: true
  });
}

export function useCreatePrivateTask() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: "always",
    mutationFn: async ({
      content,
      assigneeId,
      kind,
      notes
    }: {
      content: string;
      assigneeId: string | null;
      kind?: "task" | "note";
      notes?: string;
    }) => {
      const currentUser = requireTaskUser(user);
      const queued = await queueOfflineTaskCreation(currentUser.taskSessionToken, {
        userId: currentUser.id, userName: currentUser.name, username: currentUser.username, content, assigneeId, kind, notes
      });
      notifyTaskQueued();
      return queued;
    },
    onSuccess: async (result) => {
      if (result.queued && user?.id && user.taskSessionToken) {
        const cachedTasks = await readCachedPrivateTasks(
          user.id,
          user.taskSessionToken
        );
        queryClient.setQueryData(["private_tasks", user.id], cachedTasks);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ["private_tasks", user?.id] });
    }
  });
}

export function useSetTaskStatus() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: "always",
    mutationFn: async ({
      taskId,
      status
    }: {
      taskId: string;
      status: TaskStatus;
    }) => {
      const currentUser = requireTaskUser(user);
      await queueOfflineTaskStatus(currentUser.id, currentUser.taskSessionToken, taskId, status);
      notifyTaskQueued();
      return true;
    },
    onMutate: async ({ taskId, status }) => {
      const queryKey = ["private_tasks", user?.id] as const;
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<PersonalTask[]>(queryKey);

      queryClient.setQueryData<PersonalTask[]>(queryKey, (current) =>
        current?.map((task) =>
          task.id === taskId
            ? {
                ...task,
                status,
                completed: status === "done",
                completedAt: status === "done" ? new Date().toISOString() : null
              }
            : task
        )
      );

      return { previous, queryKey };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(context.queryKey, context.previous);
      }
    },
    onSettled: async () => {
      void queryClient.invalidateQueries({
        queryKey: ["private_tasks", user?.id]
      });
    }
  });
}

export function useDeletePrivateTask() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: "always",
    mutationFn: async (taskId: string) => {
      const currentUser = requireTaskUser(user);
      await queueOfflineTaskDeletion(currentUser.id, currentUser.taskSessionToken, taskId);
      notifyTaskQueued();
      return true;
    },
    onSuccess: async () => {
      if (user?.id && user.taskSessionToken) {
        const cachedTasks = await readCachedPrivateTasks(
          user.id,
          user.taskSessionToken
        );
        queryClient.setQueryData(["private_tasks", user.id], cachedTasks);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ["private_tasks", user?.id] });
    }
  });
}

export function useEditPrivateTask() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (edit: { taskId: string; content: string; notes: string } | { taskId: string; change: ChecklistChange }) => {
      const currentUser = requireTaskUser(user);
      if ("change" in edit) {
        await queueOfflineChecklistChange(currentUser.id, currentUser.taskSessionToken, edit.taskId, edit.change);
      } else {
        await queueOfflineTaskEdit(currentUser.id, currentUser.taskSessionToken, edit.taskId, edit.content, edit.notes);
      }
      notifyTaskQueued();
      return readCachedPrivateTasks(currentUser.id, currentUser.taskSessionToken);
    },
    onSuccess: async tasks => {
      queryClient.setQueryData(["private_tasks", user?.id], tasks);
      void queryClient.invalidateQueries({ queryKey: ["private_tasks", user?.id] });
    }
  });
}
