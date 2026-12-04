/**
 * Runtime validation for questions / answer keys (mirrors schemas/question.schema.json).
 * Dependency-free so it runs in server routes, tests and the seed importer.
 */
import type { AnswerEntry, Question } from "./types";

const SOURCES = ["pdf_doc_id", "llm", "web", "manual"];
const DIFFICULTIES = ["student", "foundation"];
const STATUSES = ["draft", "reviewed", "live", "rejected"];

export function validateAnswerEntry(entry: unknown, where: string): asserts entry is AnswerEntry {
  if (typeof entry !== "object" || entry === null) throw new Error(`${where}: entry must be an object`);
  const e = entry as Record<string, unknown>;
  if (typeof e.answer !== "string" || e.answer.trim().length < 2) {
    throw new Error(`${where}: answer must be a string of ≥2 chars`);
  }
  if (!Array.isArray(e.aliases) || e.aliases.some((a) => typeof a !== "string")) {
    throw new Error(`${where}: aliases must be an array of strings`);
  }
  if (typeof e.weight !== "number" || !Number.isInteger(e.weight) || e.weight < 1 || e.weight > 100) {
    throw new Error(`${where}: weight must be an integer 1–100`);
  }
}

export function validateQuestion(q: unknown): asserts q is Question {
  if (typeof q !== "object" || q === null) throw new Error("question must be an object");
  const o = q as Record<string, unknown>;
  if (typeof o.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(o.id)) {
    throw new Error("question.id must be a lowercase slug");
  }
  if (typeof o.prompt_text !== "string" || o.prompt_text.trim().length < 10 || o.prompt_text.length > 300) {
    throw new Error(`${o.id}: prompt_text must be 10–300 chars`);
  }
  if (typeof o.topic !== "string" || !o.topic.trim()) throw new Error(`${o.id}: topic required`);
  if (!SOURCES.includes(o.source as string)) throw new Error(`${o.id}: invalid source`);
  if (!DIFFICULTIES.includes(o.difficulty as string)) throw new Error(`${o.id}: invalid difficulty`);
  if (!STATUSES.includes(o.status as string)) throw new Error(`${o.id}: invalid status`);
  if (!Array.isArray(o.answer_key) || o.answer_key.length < 3) {
    throw new Error(`${o.id}: answer_key needs ≥3 entries`);
  }
  o.answer_key.forEach((entry, i) => validateAnswerEntry(entry, `${o.id}.answer_key[${i}]`));
  const canonical = new Set<string>();
  for (const entry of o.answer_key as AnswerEntry[]) {
    const c = entry.answer.trim().toLowerCase();
    if (canonical.has(c)) throw new Error(`${o.id}: duplicate canonical answer "${entry.answer}"`);
    canonical.add(c);
  }
  if (o.judge_rubric != null && typeof o.judge_rubric !== "string") {
    throw new Error(`${o.id}: judge_rubric must be a string or null`);
  }
  if (o.last_used_date != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(o.last_used_date))) {
    throw new Error(`${o.id}: last_used_date must be YYYY-MM-DD or null`);
  }
}

export function validateQuestionBank(bank: unknown): Question[] {
  if (!Array.isArray(bank)) throw new Error("question bank must be an array");
  const ids = new Set<string>();
  for (const q of bank) {
    validateQuestion(q);
    if (ids.has(q.id)) throw new Error(`duplicate question id: ${q.id}`);
    ids.add(q.id);
  }
  return bank as Question[];
}
