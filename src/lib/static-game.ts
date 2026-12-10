/**
 * Static game service for GitHub Pages.
 *
 * GitHub Pages serves files only — there is no server. So the question bank,
 * the daily selection and answer checking all run in the browser.
 * Consequence: the answer keys ship inside the public JavaScript bundle.
 * That is fine for a private game with friends, but it cannot be a ranked
 * contest with prizes. A server host (Vercel) is needed for hidden keys and
 * the AI judge.
 *
 * Everything here is deterministic and reuses the tested pure modules.
 */
import { selectDailyQuestions, todayUTC } from "./daily";
import { bankStats, seedQuestions } from "./questions";
import { matchAnswerKey, revealKey } from "./scoring";
import type { AnswerResponse, DailyResponse, PublicQuestion, Question } from "./types";

let cachedDate: string | null = null;
let cachedIds: string[] = [];

function publicQuestion(q: Question): PublicQuestion {
  return { id: q.id, prompt_text: q.prompt_text, topic: q.topic, difficulty: q.difficulty };
}

/** Today's 7 prompts. Same set for everyone, deterministic per UTC date. */
export function todayRound(): DailyResponse {
  const date = todayUTC();
  const bank = seedQuestions();
  if (cachedDate !== date) {
    cachedIds = selectDailyQuestions(date, bank);
    cachedDate = date;
  }
  const byId = new Map(bank.map((q) => [q.id, q]));
  const questions = cachedIds.map((id) => byId.get(id)).filter((q): q is Question => Boolean(q));
  return {
    date,
    mode: "demo",
    judgeEnabled: false,
    bank: bankStats(),
    questions: questions.map(publicQuestion),
  };
}

/** True when the id belongs to today's set (guards taps on stale tabs). */
export function isInTodayRound(questionId: string): boolean {
  return cachedDate === todayUTC() && cachedIds.includes(questionId);
}

/**
 * Check one answer in the browser: key/alias match, then fuzzy spelling.
 * Without a server there is no AI judge, so off-key answers return
 * "unavailable" with an honest message. The key is never revealed on a miss.
 */
export function resolveAnswer(questionId: string, rawAnswer: string, skip = false): AnswerResponse {
  const question = seedQuestions().find((q) => q.id === questionId);
  if (!question) throw new Error("Unknown question");

  if (skip) {
    return {
      verdict: "skipped",
      carrots: 0,
      matchedAnswer: null,
      weight: 0,
      rationale: null,
      reveal: revealKey(question.answer_key),
      judgeUsed: false,
    };
  }

  const match = matchAnswerKey(rawAnswer, question.answer_key);
  if (match) {
    return {
      verdict: "match",
      carrots: match.entry.weight,
      matchedAnswer: match.entry.answer,
      weight: match.entry.weight,
      rationale: null,
      reveal: revealKey(question.answer_key),
      judgeUsed: false,
    };
  }

  return {
    verdict: "unavailable",
    carrots: 0,
    matchedAnswer: null,
    weight: 0,
    rationale:
      "Not in the answer key. This copy checks key answers only (no AI judge). Try a synonym or an abbreviation — or reveal and skip.",
    reveal: null,
    judgeUsed: false,
  };
}
