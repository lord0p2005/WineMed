/**
 * Deterministic daily selection (deliverable 4 pseudocode lives in docs/PSEUDOCODE.md).
 *
 * - Seeded by the UTC date: everyone gets the same 7 prompts on the same day.
 * - Demo mode (no Supabase): selection is a PURE function of (date, question pool)
 *   so a server restart can never change the day's set mid-day.
 * - Live mode (Supabase): recently-used questions are deprioritized and the set
 *   is persisted atomically; once persisted it never changes mid-day.
 */
import { QUESTIONS_PER_DAY, RECENT_EXCLUSION_DAYS } from "./constants";
import type { Difficulty, Question } from "./types";

/** FNV-1a 32-bit hash → stable unsigned integer. */
export function hash32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function todayUTC(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function daysBefore(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Difficulty slots for a 7-question round: 4 student, 3 foundation. */
const DIFFICULTY_PATTERN: Difficulty[] = [
  "student",
  "foundation",
  "student",
  "student",
  "foundation",
  "student",
  "foundation",
];

export interface SelectionOptions {
  /** When set (live mode), questions used within N days sort after fresh ones. */
  excludeRecentDays?: number;
}

/**
 * Pure, deterministic selection of 7 question ids.
 * Throws if fewer than 7 eligible questions exist — never publish a partial set.
 */
export function selectDailyQuestions(
  date: string,
  questions: Question[],
  opts: SelectionOptions = {},
): string[] {
  const eligible = questions.filter((q) => q.status !== "rejected");
  if (eligible.length < QUESTIONS_PER_DAY) {
    throw new Error(`Not enough eligible questions: ${eligible.length} < ${QUESTIONS_PER_DAY}`);
  }

  const score = (q: Question) => hash32(`${date}:${q.id}`);
  const cutoff = opts.excludeRecentDays ? daysBefore(date, opts.excludeRecentDays) : null;
  const isRecent = (q: Question) =>
    cutoff !== null && q.last_used_date != null && q.last_used_date >= cutoff;

  // Deterministic order: fresh questions first (live mode), then date-seeded hash.
  const ordered = [...eligible].sort((a, b) => {
    const ra = isRecent(a) ? 1 : 0;
    const rb = isRecent(b) ? 1 : 0;
    if (ra !== rb) return ra - rb;
    const ha = score(a);
    const hb = score(b);
    if (ha !== hb) return ha - hb;
    return a.id.localeCompare(b.id);
  });

  const buckets: Record<Difficulty, Question[]> = {
    student: ordered.filter((q) => q.difficulty === "student"),
    foundation: ordered.filter((q) => q.difficulty === "foundation"),
  };
  const used = new Set<string>();
  const topicCount = new Map<string, number>();
  const picked: Question[] = [];

  const takeFrom = (list: Question[]): Question | undefined => {
    // Prefer the least-represented topic (topic mix once more topics exist).
    const unused = list.filter((q) => !used.has(q.id));
    if (unused.length === 0) return undefined;
    let best = unused[0];
    let bestCount = topicCount.get(best.topic) ?? 0;
    for (const q of unused) {
      const c = topicCount.get(q.topic) ?? 0;
      if (c < bestCount) {
        best = q;
        bestCount = c;
      }
    }
    return best;
  };

  for (const want of DIFFICULTY_PATTERN) {
    const other: Difficulty = want === "student" ? "foundation" : "student";
    const q = takeFrom(buckets[want]) ?? takeFrom(buckets[other]);
    if (!q) break;
    picked.push(q);
    used.add(q.id);
    topicCount.set(q.topic, (topicCount.get(q.topic) ?? 0) + 1);
  }

  // Fallback fill (only reachable with skewed difficulty pools).
  for (const q of ordered) {
    if (picked.length >= QUESTIONS_PER_DAY) break;
    if (!used.has(q.id)) {
      picked.push(q);
      used.add(q.id);
    }
  }

  if (picked.length < QUESTIONS_PER_DAY) {
    throw new Error("Could not fill a 7-question set");
  }
  return picked.map((q) => q.id);
}

export { RECENT_EXCLUSION_DAYS };
