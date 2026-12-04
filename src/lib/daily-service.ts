/**
 * Daily-set orchestration shared by /api/daily and /api/answer.
 * Live mode persists the set and updates last_used_date; demo mode recomputes
 * the same pure date-seeded selection every time (restart-proof).
 */
import { getStore } from "./store";
import { RECENT_EXCLUSION_DAYS, selectDailyQuestions, todayUTC } from "./daily";
import { judgeEnabled } from "./judge";
import type { DailyResponse, PublicQuestion, Question } from "./types";

interface CacheEntry {
  questions: Question[];
  mode: "demo" | "live";
  bank: { questions: number; topics: number };
}

const g = globalThis as unknown as { __medroundDaily?: Map<string, CacheEntry> };
function cache() {
  if (!g.__medroundDaily) g.__medroundDaily = new Map();
  return g.__medroundDaily;
}

export async function getDaily(date: string = todayUTC()): Promise<DailyResponse & { full: Question[] }> {
  const store = getStore();
  const cached = cache().get(date);
  if (cached) {
    return {
      date,
      mode: cached.mode,
      judgeEnabled: judgeEnabled(),
      bank: cached.bank,
      questions: cached.questions.map(toPublic),
      full: cached.questions,
    };
  }

  const eligible = await store.getEligibleQuestions();
  const bank = { questions: eligible.length, topics: new Set(eligible.map((q) => q.topic)).size };

  let ids: string[];
  let full: Question[];

  const persisted = await store.getDailySet(date);
  if (persisted) {
    ids = persisted.question_ids;
    const loaded = await Promise.all(ids.map((id) => store.getQuestionById(id)));
    full = loaded.filter((q): q is Question => q !== null);
    if (full.length !== ids.length) throw new Error("Persisted daily set references missing questions");
  } else {
    ids = selectDailyQuestions(date, eligible, {
      excludeRecentDays: store.mode === "live" ? RECENT_EXCLUSION_DAYS : undefined,
    });
    const canonical = await store.persistDailySet(date, ids);
    ids = canonical.question_ids;
    const byId = new Map(eligible.map((q) => [q.id, q]));
    full = ids.map((id) => byId.get(id)).filter((q): q is Question => Boolean(q));
    if (full.length !== ids.length) throw new Error("Daily set references missing questions");
    if (store.mode === "live") await store.markUsed(ids, date);
  }

  cache().set(date, { questions: full, mode: store.mode, bank });
  for (const key of cache().keys()) {
    if (key < date) cache().delete(key);
  }

  return {
    date,
    mode: store.mode,
    judgeEnabled: judgeEnabled(),
    bank,
    questions: full.map(toPublic),
    full,
  };
}

function toPublic(q: Question): PublicQuestion {
  return { id: q.id, prompt_text: q.prompt_text, topic: q.topic, difficulty: q.difficulty };
}
