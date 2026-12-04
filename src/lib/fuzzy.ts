/**
 * Fuzzy spelling tolerance for key matching ("close-enough answers accepted").
 * Bounded Levenshtein with a length-scaled threshold so short answers stay strict.
 */

export function maxDistance(len: number): number {
  if (len <= 4) return 0; // "statin" vs "statins" handled at len 6; tiny words exact-only
  if (len <= 8) return 1;
  return 2;
}

/** Classic DP Levenshtein with an early-exit band. */
export function levenshtein(a: string, b: string, cap = Infinity): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > cap) return cap + 1;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > cap) return cap + 1;
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

export interface FuzzyHit {
  candidate: string;
  distance: number;
}

/**
 * Clinically opposite terms that are edit-distance-close must NEVER fuzzy-match
 * (hypotension ≠ hypertension, hypokalemia ≠ hyperkalemia, etc.).
 */
const CONFUSABLE_PREFIXES: [string, string][] = [["hypo", "hyper"]];

export function confusable(a: string, b: string): boolean {
  for (const [p, q] of CONFUSABLE_PREFIXES) {
    if ((a.startsWith(p) && b.startsWith(q)) || (a.startsWith(q) && b.startsWith(p))) return true;
  }
  return false;
}

/** Best candidate within the length-scaled edit-distance budget, or null. */
export function fuzzyMatch(input: string, candidates: string[]): FuzzyHit | null {
  let best: FuzzyHit | null = null;
  for (const candidate of candidates) {
    if (confusable(input, candidate)) continue;
    const budget = maxDistance(Math.max(input.length, candidate.length));
    if (budget === 0) {
      if (input === candidate) return { candidate, distance: 0 };
      continue;
    }
    const d = levenshtein(input, candidate, budget);
    if (d <= budget && (best === null || d < best.distance)) {
      best = { candidate, distance: d };
    }
  }
  return best;
}
