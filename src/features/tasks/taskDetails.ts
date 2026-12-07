import { extractContractTags, normalizeContractNif } from "./taskMentions";
import { readChecklist, writeChecklist, type ChecklistItem } from "./taskChecklist";

export type TaskContractRef = { nif: string; id: string };
type TaskDetails = { dueDate: string; contracts: TaskContractRef[] };

// The existing encrypted notes field travels with assigned tasks and offline edits.
// Keep the header before the checklist so clients that edit checkmarks preserve it.
const header = "@mes-taches/1 ";
const noDetails: TaskDetails = { dueDate: "", contracts: [] };

function isValidDueDate(value: unknown): value is string {
  if (value === "") return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value + "T12:00:00Z");
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

export function readTaskDetails(notes?: string) {
  const checklist = readChecklist(notes);
  const { body } = checklist;
  if (body.startsWith(header)) {
    const end = body.indexOf("\n");
    const line = end === -1 ? body : body.slice(0, end);
    try {
      const data = JSON.parse(line.slice(header.length));
      if (data && typeof data === "object" &&
          isValidDueDate(data.dueDate) &&
          Array.isArray(data.contracts) && data.contracts.every((ref: TaskContractRef | null) =>
            ref && typeof ref.nif === "string" && typeof ref.id === "string")) {
        return { items: checklist.items, body: end === -1 ? "" : body.slice(end + 1),
          dueDate: data.dueDate, contracts: data.contracts as TaskContractRef[] };
      }
    } catch { /* Unrecognized headers remain part of the original text. */ }
  }
  return { ...checklist, ...noDetails };
}

export function writeTaskDetails(content: string, body: string, items: ChecklistItem[], dueDate: string, refs: TaskContractRef[]) {
  const tags = new Set(extractContractTags(content).map(normalizeContractNif));
  const contracts = refs.filter(ref => tags.has(normalizeContractNif(ref.nif)));
  if (!dueDate && !contracts.length) return writeChecklist(body, items);
  const firstLine = header + JSON.stringify({ dueDate, contracts });
  return writeChecklist(body ? firstLine + "\n" + body : firstLine, items);
}
