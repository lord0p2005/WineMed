/**
 * Today's Gemini round, cached in the browser.
 *
 * One round = 7 questions, generated in a single Gemini call. The round is
 * saved for its UTC date so the set never changes mid-day and a reload does not
 * cost another API call. Rounds older than a few days are dropped to bound
 * storage growth.
 *
 * The answer keys live in this cache (and in the page state). That is the
 * accepted trade-off of a static site: fine for friends, not for prizes.
 */
import type { Question } from "./types";
import { validateQuestion } from "./validate";

export const ROUNDS_KEY = "medround:rounds:v1";
const KEEP_ROUNDS = 5;

export type RoundSource = "gemini" | "bank";

export interface StoredRound {
  date: string;
  source: RoundSource;
  questions: Question[];
  createdAt: number;
}

function readAll(): Record<string, StoredRound> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(ROUNDS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) return {};
    return parsed as Record<string, StoredRound>;
  } catch {
    return {};
  }
}

function writeAll(rounds: Record<string, StoredRound>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ROUNDS_KEY, JSON.stringify(rounds));
  } catch {
    // Storage full/blocked — the round still works for this session.
  }
}

/** A stored round for `date`, or null when there is none (or it is broken). */
export function loadRound(date: string): StoredRound | null {
  const stored = readAll()[date];
  if (!stored || stored.source !== "gemini") return null;
  if (!Array.isArray(stored.questions) || stored.questions.length !== 7) return null;
  try {
    stored.questions.forEach(validateQuestion);
  } catch {
    return null;
  }
  return stored;
}

/** Save a round and keep only the newest few dates. */
export function saveRound(round: StoredRound): void {
  const all = readAll();
  all[round.date] = round;
  const keep = Object.keys(all).sort().slice(-KEEP_ROUNDS);
  const next: Record<string, StoredRound> = {};
  for (const date of keep) next[date] = all[date];
  writeAll(next);
}

export function clearRound(date: string): void {
  const all = readAll();
  if (!all[date]) return;
  delete all[date];
  writeAll(all);
}

/** Recent prompts, so a new round does not repeat the last days. */
export function recentPrompts(date: string, days = 3): string[] {
  const all = readAll();
  const dates = Object.keys(all)
    .filter((d) => d < date)
    .sort()
    .slice(-days);
  return dates.flatMap((d) => (all[d]?.questions ?? []).map((q) => q.prompt_text));
}
