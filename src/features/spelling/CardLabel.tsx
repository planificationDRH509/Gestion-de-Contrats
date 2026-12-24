import { memo } from "react";
import "./cardLabel.css";

const tokens = (value: string) => value.match(/[\p{L}\p{M}\d]+|\s+|./gu) ?? [];

// Match unchanged tokens in order, keeping the first copy of a repeated phrase.
// Most labels only need direct comparisons (accents, case or typos).
function differences(actual: string[], expected: string[]) {
  const changed = new Set<number>();
  if (actual.length === expected.length) {
    actual.forEach((part, i) => { if (part !== expected[i]) changed.add(i); });
    return changed;
  }

  // Anchor the suffix too: in "Centre de santé Centre de santé de Jacmel"
  // the last "de" belongs to the name, not to the repeated phrase.
  let start = 0, end = actual.length, targetEnd = expected.length;
  while (start < end && actual[start] === expected[start]) start++;
  while (end > start && targetEnd > start && actual[end - 1] === expected[targetEnd - 1]) {
    end--; targetEnd--;
  }
  if (end === start) return changed.add(Math.max(0, start - 1));
  // Bound the alignment cost even for very large pasted values.
  if (targetEnd === start || (end - start) * (targetEnd - start) > 100_000) {
    for (let i = start; i < end; i++) changed.add(i);
    return changed;
  }
  const matches: Uint16Array[] = [];
  matches[end] = new Uint16Array(targetEnd - start + 1);
  for (let i = end - 1; i >= start; i--) {
    matches[i] = new Uint16Array(targetEnd - start + 1);
    for (let j = targetEnd - start - 1; j >= 0; j--) {
      matches[i][j] = actual[i] === expected[start + j] ? 1 + matches[i + 1][j + 1]
        : Math.max(matches[i + 1][j], matches[i][j + 1]);
    }
  }
  let i = start, j = 0;
  while (i < end) {
    if (start + j < targetEnd && actual[i] === expected[start + j]) { i++; j++; }
    else if (start + j < targetEnd && matches[i][j + 1] > matches[i + 1][j]) {
      // A missing space has no glyph of its own. Mark the adjoining word.
      if (!expected[start + j].trim() && i > 0) changed.add(i - 1);
      j++;
    } else changed.add(i++);
  }
  return changed;
}

export const CardLabel = memo(function CardLabel({ value, correction, editable }: {
  value: string;
  correction?: string;
  editable?: boolean;
}) {
  if (!correction) return value;
  const parts = tokens(value);
  const changed = differences(parts.map(part => part.normalize("NFC")), tokens(correction));
  const content = parts.map((part, i) => {
    if (!changed.has(i)) return part;
    const space = !part.trim();
    if (space && (changed.has(i - 1) || changed.has(i + 1))) return part;
    return <span key={i} aria-invalid="spelling"
      className={space ? "contract-spelling-error is-space" : "contract-spelling-error"}>{part}</span>;
  });
  return editable ? <button type="button" className="contract-spelling-button">{content}</button> : <>{content}</>;
});
