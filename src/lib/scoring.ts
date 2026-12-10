/**
 * Step-2 scoring: normalize → exact/alias match against the answer key →
 * fuzzy spelling tolerance. The LLM judge (step 4) only runs when this misses.
 */
import type { AnswerEntry } from "./types";
import { compact, normalizeAnswer } from "./normalize";
import { fuzzyMatch } from "./fuzzy";

export interface KeyMatch {
  entry: AnswerEntry;
  via: "exact" | "alias" | "fuzzy" | "contains";
}

interface NormalizedEntry {
  entry: AnswerEntry;
  forms: string[]; // normalized canonical + aliases
}

/**
 * Words that reverse an answer. "not hypertension" is not "hypertension".
 * Apostrophes are stripped by normalizeAnswer, so "isn't" arrives as "isnt".
 */
const NEGATIONS = new Set([
  "not",
  "no",
  "never",
  "without",
  "non",
  "none",
  "negative",
  "nor",
  "isnt",
  "arent",
  "doesnt",
  "dont",
  "wont",
  "cant",
  "cannot",
]);

/** True when the answer contains a negation word. */
export function isNegated(norm: string): boolean {
  return norm.split(" ").some((w) => NEGATIONS.has(w));
}

function normalizeKey(key: AnswerEntry[]): NormalizedEntry[] {
  return key.map((entry) => ({
    entry,
    forms: [entry.answer, ...entry.aliases].map(normalizeAnswer).filter(Boolean),
  }));
}

/**
 * Match a raw player answer against the key. Returns the matched entry
 * (whose stored weight is always the award) or null.
 */
export function matchAnswerKey(raw: string, key: AnswerEntry[]): KeyMatch | null {
  const norm = normalizeAnswer(raw);
  if (!norm) return null;
  const normCompact = compact(norm);
  const entries = normalizeKey(key);

  // 1) Exact canonical / alias match (also whitespace-insensitive).
  for (const { entry, forms } of entries) {
    for (let i = 0; i < forms.length; i++) {
      if (forms[i] === norm || compact(forms[i]) === normCompact) {
        return { entry, via: i === 0 ? "exact" : "alias" };
      }
    }
  }

  // A negated answer must never reach the loose matchers below
  // ("not hypertension" is not a synonym for "hypertension").
  if (isNegated(norm)) return null;

  // 2) Fuzzy spelling tolerance across every canonical form and alias.
  const allForms = entries.flatMap(({ forms }) => forms);
  const hit = fuzzyMatch(norm, allForms);
  if (hit) {
    const owner = entries.find(({ forms }) => forms.includes(hit.candidate));
    if (owner) return { entry: owner.entry, via: "fuzzy" };
  }

  // 3) Containment: "i think hypertension" → hypertension. Only when the
  //    canonical form is specific (≥6 chars) and the extra words are few.
  const normWords = norm.split(" ");
  for (const { entry, forms } of entries) {
    for (const form of forms) {
      if (form.length < 6) continue;
      const formWords = form.split(" ");
      if (normWords.length > formWords.length + 2) continue;
      if (norm === form) continue;
      if (norm.includes(form)) return { entry, via: "contains" };
    }
  }

  return null;
}

/** Top answers revealed after a question is resolved (never on wrong tries). */
export function revealKey(key: AnswerEntry[], limit = 6): { answer: string; weight: number }[] {
  return [...key]
    .sort((a, b) => b.weight - a.weight || a.answer.localeCompare(b.answer))
    .slice(0, limit)
    .map(({ answer, weight }) => ({ answer, weight }));
}
