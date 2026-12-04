/**
 * No-account play storage: localStorage (chosen default — zero friction, zero
 * cost; see README for the trade-off vs anonymous Supabase rows).
 * Pure helpers here are unit-tested; React components stay thin.
 */
import { rankForCarrots, type Rank } from "./constants";
import type { AnswerResponse, RevealEntry } from "./types";

export const STORAGE_KEY = "medround:v1";

export interface DayResult {
  status: "solved" | "skipped";
  carrots: number;
  matchedAnswer: string | null;
  rationale: string | null;
  reveal: RevealEntry[] | null;
  judgeUsed: boolean;
}

export interface DayState {
  startedAt: number | null;
  finishedAt: number | null;
  results: Record<string, DayResult>;
  claimedRankId: string | null;
}

export interface PlayerState {
  bank: number;
  bestRankId: string | null;
  streak: number;
  lastCompletedDate: string | null;
  days: Record<string, DayState>;
}

export function defaultPlayer(): PlayerState {
  return { bank: 0, bestRankId: null, streak: 0, lastCompletedDate: null, days: {} };
}

export function emptyDay(): DayState {
  return { startedAt: null, finishedAt: null, results: {}, claimedRankId: null };
}

export function loadPlayer(): PlayerState {
  if (typeof window === "undefined") return defaultPlayer();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultPlayer();
    const parsed = JSON.parse(raw) as Partial<PlayerState>;
    return {
      bank: typeof parsed.bank === "number" ? parsed.bank : 0,
      bestRankId: typeof parsed.bestRankId === "string" ? parsed.bestRankId : null,
      streak: typeof parsed.streak === "number" ? parsed.streak : 0,
      lastCompletedDate: typeof parsed.lastCompletedDate === "string" ? parsed.lastCompletedDate : null,
      days: parsed.days && typeof parsed.days === "object" ? parsed.days : {},
    };
  } catch {
    return defaultPlayer();
  }
}

export function savePlayer(state: PlayerState): void {
  if (typeof window === "undefined") return;
  // Keep the last 14 days only — bound storage growth.
  const dates = Object.keys(state.days).sort().slice(-14);
  const days: Record<string, DayState> = {};
  for (const d of dates) days[d] = state.days[d];
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, days }));
  } catch {
    // Storage full/blocked — game still works for this session.
  }
}

export function yesterdayUTC(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function computeStreak(prev: Pick<PlayerState, "streak" | "lastCompletedDate">, date: string): number {
  if (prev.lastCompletedDate === date) return Math.max(prev.streak, 1);
  if (prev.lastCompletedDate === yesterdayUTC(date)) return prev.streak + 1;
  return 1;
}

export function earnedToday(day: DayState): number {
  return Object.values(day.results).reduce((sum, r) => sum + r.carrots, 0);
}

export interface ApplyOutcome {
  state: PlayerState;
  justFinished: boolean;
  newBestRank: Rank | null;
}

/**
 * Apply a server answer response to player state. Awards carrots exactly once
 * per question (the server also enforces this via the session solve registry).
 * Completing all 7 updates the streak and claims the highest eligible rank.
 */
export function applyAnswer(
  prev: PlayerState,
  date: string,
  questionIds: string[],
  questionId: string,
  resp: AnswerResponse,
  now: number,
): ApplyOutcome {
  const resolved =
    resp.verdict === "match" || resp.verdict === "novel" || resp.verdict === "already" || resp.verdict === "skipped";
  if (!resolved) return { state: prev, justFinished: false, newBestRank: null };

  const day = prev.days[date] ?? emptyDay();
  if (day.results[questionId]) return { state: prev, justFinished: false, newBestRank: null };

  const result: DayResult = {
    status: resp.verdict === "skipped" ? "skipped" : "solved",
    carrots: resp.carrots,
    matchedAnswer: resp.matchedAnswer,
    rationale: resp.rationale,
    reveal: resp.reveal,
    judgeUsed: resp.judgeUsed,
  };
  const results = { ...day.results, [questionId]: result };
  let state: PlayerState = {
    ...prev,
    bank: prev.bank + resp.carrots,
    days: { ...prev.days, [date]: { ...day, results } },
  };

  const allDone = questionIds.every((id) => results[id]);
  let justFinished = false;
  let newBestRank: Rank | null = null;
  if (allDone && !day.finishedAt) {
    justFinished = true;
    const streak = computeStreak(prev, date);
    const rank = rankForCarrots(state.bank);
    let bestRankId = prev.bestRankId;
    let claimedRankId = day.claimedRankId;
    if (rank && rank.id !== prev.bestRankId) {
      bestRankId = rank.id;
      claimedRankId = rank.id;
      newBestRank = rank;
    }
    state = {
      ...state,
      streak,
      lastCompletedDate: date,
      bestRankId,
      days: {
        ...state.days,
        [date]: { ...state.days[date], finishedAt: now, claimedRankId },
      },
    };
  }
  return { state, justFinished, newBestRank };
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function buildShareText(opts: {
  date: string;
  earned: number;
  elapsedMs: number;
  streak: number;
  rank: Rank | null;
  results: (DayResult | undefined)[];
  origin: string;
}): string {
  const squares = opts.results.map((r) => (r?.status === "solved" ? "🟧" : "⬜")).join("");
  const rankLine = opts.rank ? `${opts.rank.emoji} ${opts.rank.name}` : "🩹 Unranked";
  return [
    `Medround 🩺 ${opts.date}`,
    `🥕 ${opts.earned} carrots · ⏱ ${formatClock(opts.elapsedMs)} · ${opts.streak}🔥`,
    `${rankLine}`,
    squares,
    opts.origin,
  ].join("\n");
}
