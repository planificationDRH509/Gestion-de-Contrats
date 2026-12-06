export type ChecklistItem = { key: number; label: string; checked: boolean };
export type ChecklistChange = { index: number; label: string; checked: boolean };

// Keep the checklist readable in clients which only display the notes field.
export function readChecklist(notes = "") {
  const lines = notes.split("\n");
  const items: ChecklistItem[] = [];
  let start = lines.length;
  while (start > 0) {
    const match = /^- \[([ xX])\] (.+)$/.exec(lines[start - 1]);
    if (!match) break;
    items.push({ key: start, label: match[2], checked: match[1] !== " " });
    start--;
  }
  if (!items.length || (start > 0 && lines[start - 1] !== "")) {
    return { body: notes, items: [] as ChecklistItem[] };
  }
  return { body: lines.slice(0, Math.max(0, start - 1)).join("\n"), items: items.reverse() };
}

export function writeChecklist(body: string, items: ChecklistItem[]) {
  const rows = items.filter(item => item.label.trim()).map(item =>
    `- [${item.checked ? "x" : " "}] ${item.label.trim()}`
  );
  if (!rows.length) return body;
  return (body ? body + "\n\n" : "") + rows.join("\n");
}
