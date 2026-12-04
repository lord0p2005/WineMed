/**
 * Single source of truth for game configuration.
 * Swap the ladder here without touching game logic.
 */

export interface Rank {
  id: string;
  name: string;
  emoji: string;
  /** Cumulative lifetime carrots required to claim this rank. */
  threshold: number;
}

/** Medical progression ladder — cumulative carrot thresholds. */
export const RANKS: readonly Rank[] = [
  { id: "bandage", name: "Bandage", emoji: "🩹", threshold: 30 },
  { id: "injection", name: "Injection", emoji: "💉", threshold: 80 },
  { id: "stethoscope", name: "Stethoscope", emoji: "🩺", threshold: 160 },
  { id: "scalpel", name: "Scalpel", emoji: "🔪", threshold: 250 },
  { id: "surgeon", name: "Surgeon", emoji: "🧑‍⚕️", threshold: 340 },
] as const;

export const QUESTIONS_PER_DAY = 7;

/** In production (Supabase) mode, avoid questions used within this window. */
export const RECENT_EXCLUSION_DAYS = 14;

/** Shared game-day boundary: everyone gets the same set on the same UTC date. */
export const GAME_TIMEZONE = "UTC";

export const DISCLAIMER = "For education and entertainment. Not clinical advice.";

export const MAX_ANSWER_LENGTH = 200;

/** Server-side judge cost guard: answers per session per minute. */
export const RATE_LIMIT_PER_MINUTE = 40;

/** Highest rank whose cumulative threshold the player has reached (or null). */
export function rankForCarrots(total: number): Rank | null {
  let best: Rank | null = null;
  for (const rank of RANKS) {
    if (total >= rank.threshold) best = rank;
  }
  return best;
}

/** Next rank the player is working toward (or null at the top). */
export function nextRank(total: number): Rank | null {
  for (const rank of RANKS) {
    if (total < rank.threshold) return rank;
  }
  return null;
}

export function rankById(id: string | null | undefined): Rank | null {
  return RANKS.find((r) => r.id === id) ?? null;
}
