/**
 * The repo IS the question database (demo mode).
 * Every data/questions/*.json file is auto-discovered at build time via
 * scripts/build-question-bank.mjs → question-bank.generated.ts.
 * Add a topic by dropping a JSON file in data/questions/ — no code changes.
 * All questions ship as UNREVIEWED DRAFTS; the app labels itself a private
 * demo until a human approves questions via /review (live mode).
 */
import { QUESTION_FILES } from "./question-bank.generated";
import { validateQuestionBank } from "./validate";
import type { Question } from "./types";

let bank: Question[] | null = null;

export function seedQuestions(): Question[] {
  if (!bank) {
    const all: unknown[] = [];
    for (const file of QUESTION_FILES) {
      if (!Array.isArray(file)) throw new Error("Each question file must be a JSON array");
      all.push(...file);
    }
    bank = validateQuestionBank(all); // also enforces unique ids across ALL files
  }
  return bank;
}

export function bankStats(): { questions: number; topics: number } {
  const questions = seedQuestions();
  return { questions: questions.length, topics: new Set(questions.map((q) => q.topic)).size };
}
