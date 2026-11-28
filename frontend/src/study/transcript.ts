// Pure transcript helpers (unit-tested in transcript.test.ts).

export interface TimedLine {
  start_s: number;
  end_s: number;
  text: string;
}

/**
 * Index of the line being spoken at `t`: the last line that has started.
 * Returns -1 before the first line. Lines must be sorted by start (they are).
 */
export function findActiveIndex(lines: readonly TimedLine[], t: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].start_s <= t) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

function normalise(s: string): string {
  return s.toLocaleLowerCase();
}

/** Indices of lines containing `query` (case-insensitive). Empty query -> []. */
export function findMatches(lines: readonly TimedLine[], query: string): number[] {
  const q = normalise(query.trim());
  if (!q) return [];
  const out: number[] = [];
  lines.forEach((line, i) => {
    if (normalise(line.text).includes(q)) out.push(i);
  });
  return out;
}

export interface TextPart {
  text: string;
  match: boolean;
}

/** Split `text` into matching / non-matching parts for <mark> highlighting. */
export function highlightParts(text: string, query: string): TextPart[] {
  const q = normalise(query.trim());
  const lower = normalise(text);
  // Lowercasing can change length for a few characters (e.g. "İ"); don't risk misaligned marks.
  if (!q || lower.length !== text.length) return [{ text, match: false }];
  const parts: TextPart[] = [];
  let from = 0;
  for (let at = lower.indexOf(q); at !== -1; at = lower.indexOf(q, at + q.length)) {
    if (at > from) parts.push({ text: text.slice(from, at), match: false });
    parts.push({ text: text.slice(at, at + q.length), match: true });
    from = at + q.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), match: false });
  return parts.length ? parts : [{ text, match: false }];
}
