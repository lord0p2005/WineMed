/**
 * The hand-curated cardiology seed bank (build step 1).
 * All 50 questions ship as UNREVIEWED DRAFTS — the app labels itself a private
 * demo until a human approves questions via /review (live mode).
 */
import raw from "../../data/questions.cardiology.json";
import { validateQuestionBank } from "./validate";
import type { Question } from "./types";

let bank: Question[] | null = null;

export function seedQuestions(): Question[] {
  if (!bank) bank = validateQuestionBank(raw as unknown);
  return bank;
}
