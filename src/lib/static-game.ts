/**
 * Game service for the static GitHub Pages build.
 *
 * There is no server, so the round, the answer checking and the AI judge all
 * run in the browser. Two kinds of round exist:
 * - "gemini": 7 questions made by the Gemini API in one call, cached for the day.
 * - "bank": the built-in, deterministic 7 from data/questions/ (no key needed).
 *
 * Scoring order: exact/alias match → fuzzy spelling → optional Gemini judge.
 * The judge is the only path that can accept an off-key answer, and a failed
 * judge call never scores the answer wrong — the player may retry.
 */
import { selectDailyQuestions } from "./daily";
import { seedQuestions } from "./questions";
import { matchAnswerKey, revealKey } from "./scoring";
import type { AnswerResponse, JudgeResult, Question } from "./types";
import { MAX_ANSWER_LENGTH } from "./constants";

/** Deterministic 7 questions from the built-in bank (same set for everyone). */
export function seedRound(date: string): Question[] {
  const bank = seedQuestions();
  const ids = selectDailyQuestions(date, bank);
  const byId = new Map(bank.map((q) => [q.id, q]));
  return ids.map((id) => byId.get(id)).filter((q): q is Question => Boolean(q));
}

export interface ResolveOptions {
  skip?: boolean;
  /** Optional browser-side Gemini judge, used only when the key match misses. */
  judge?: (question: Question, answer: string) => Promise<JudgeResult>;
}

/**
 * Check one answer in the browser. The question comes from the active round, so
 * Gemini questions and bank questions take the same path.
 */
export async function resolveAnswer(
  question: Question,
  rawAnswer: string,
  opts: ResolveOptions = {},
): Promise<AnswerResponse> {
  if (opts.skip) {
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

  const answer = rawAnswer.trim().slice(0, MAX_ANSWER_LENGTH);
  if (!answer) {
    return {
      verdict: "unavailable",
      carrots: 0,
      matchedAnswer: null,
      weight: 0,
      rationale: "Type an answer first, or reveal and skip.",
      reveal: null,
      judgeUsed: false,
    };
  }

  const match = matchAnswerKey(answer, question.answer_key);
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

  if (opts.judge) {
    try {
      const verdict = await opts.judge(question, answer);
      if (verdict.verdict === "incorrect") {
        return {
          verdict: "incorrect",
          carrots: 0,
          matchedAnswer: null,
          weight: 0,
          rationale: verdict.rationale ?? "Not quite — try again. The clock keeps running!",
          reveal: null,
          judgeUsed: true,
        };
      }
      // match or novel: both score the judge's (validated) weight.
      return {
        verdict: verdict.verdict,
        carrots: verdict.weight,
        matchedAnswer: verdict.matched_key,
        weight: verdict.weight,
        rationale: verdict.rationale,
        reveal: revealKey(question.answer_key),
        judgeUsed: true,
      };
    } catch {
      return {
        verdict: "unavailable",
        carrots: 0,
        matchedAnswer: null,
        weight: 0,
        rationale: "The AI judge did not answer. Check the key and your connection, then try again.",
        reveal: null,
        judgeUsed: true,
      };
    }
  }

  return {
    verdict: "unavailable",
    carrots: 0,
    matchedAnswer: null,
    weight: 0,
    rationale:
      "Not in the answer key. Add a Gemini key in settings to check other valid answers, or try a synonym — or reveal and skip.",
    reveal: null,
    judgeUsed: false,
  };
}
