/* Pure text helpers shared by the editor metrics readout and command palette.
   Kept DOM- and framework-free so Node runs unit tests directly. */

/** Counts readable words: CJK characters individually, plus Latin/numeric tokens. */
export function countWords(text: string): number {
  let count = 0;
  let inLatin = false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      if (inLatin) {
        count++;
        inLatin = false;
      }
      count++;
      continue;
    }
    const isSpace = code <= 32 || code === 0x3000;
    if (isSpace) {
      if (inLatin) {
        count++;
        inLatin = false;
      }
    } else if (
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      code === 95 ||
      code === 45
    ) {
      inLatin = true;
    } else if (inLatin) {
      count++;
      inLatin = false;
    }
  }
  if (inLatin) count++;
  return count;
}

export interface SearchableEntry {
  label: string;
  keywords?: string;
  meta?: string;
}

/** Scores a command or heading against a query (higher is better, 0 = no match). */
export function matchScore(query: string, item: SearchableEntry): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const label = item.label.toLowerCase();
  const hay = `${label} ${item.keywords ?? ''} ${item.meta ?? ''}`.toLowerCase();
  if (label === q) return 100;
  if (label.startsWith(q)) return 80;
  const idx = label.indexOf(q);
  if (idx >= 0) return 60 - Math.min(idx, 20);
  if (hay.includes(q)) return 35;
  let qi = 0;
  for (let i = 0; i < hay.length && qi < q.length; i++) {
    if (hay[i] === q[qi]) qi++;
  }
  return qi === q.length ? 15 : 0;
}
