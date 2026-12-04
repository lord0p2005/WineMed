/**
 * Server-side LLM answer judge (step 4). Temperature 0, strict JSON,
 * cross-field validation, and the exact prompt mirrored in prototype/prompts.py.
 * NEVER import this from client code — the API key stays on the server.
 */
import OpenAI from "openai";
import type { AnswerEntry, JudgeResult, Question } from "./types";
import { normalizeAnswer } from "./normalize";

export const JUDGE_SYSTEM_PROMPT = `You are the answer judge for a medical trivia game for early-clinical medical students. You receive a prompt, its answer key (canonical answers with aliases and rarity weights from 1 to 100), an optional judging rubric, and a player's answer. Classify the answer as exactly one verdict:
- "match": the player's answer is the same concept as a key entry, including true synonyms, abbreviations, and reasonable spelling variants. Set matched_key to that entry's canonical answer EXACTLY as written in the key, and set weight to that entry's stored weight EXACTLY. Never invent or adjust a weight for a match.
- "novel": the answer is medically correct for the prompt at early-clinical level but is not equivalent to any key entry. Set matched_key to null and weight to an integer 1-100 reflecting rarity relative to the key (common textbook answers 5-25, less common 30-55, rare 60-90).
- "incorrect": the answer is wrong, too vague to check, a category rather than a specific answer when specifics are expected, or you are uncertain. Set matched_key to null and weight to 0.
Be conservative: prefer "incorrect" over guessing. Follow the rubric when provided. rationale is one short sentence explaining a novel or incorrect verdict, or null for obvious matches. This is an educational game, not clinical advice. Output strict JSON only, matching the provided schema.`;

export function buildJudgeUserPrompt(question: Question, answer: string): string {
  const key = question.answer_key.map((e) => ({
    answer: e.answer,
    aliases: e.aliases,
    weight: e.weight,
  }));
  return [
    `PROMPT: ${question.prompt_text}`,
    `DIFFICULTY: ${question.difficulty}`,
    `ANSWER_KEY: ${JSON.stringify(key)}`,
    question.judge_rubric ? `RUBRIC: ${question.judge_rubric}` : "RUBRIC: (none)",
    `PLAYER_ANSWER: ${answer}`,
    "Classify the player's answer. Output JSON only.",
  ].join("\n");
}

/** JSON Schema for OpenAI structured outputs (strict object, all fields required). */
export const JUDGE_RESPONSE_SCHEMA = {
  name: "judge_response",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["verdict", "matched_key", "weight", "rationale"],
    properties: {
      verdict: { type: "string", enum: ["match", "novel", "incorrect"] },
      matched_key: { type: ["string", "null"] },
      weight: { type: "integer", minimum: 0, maximum: 100 },
      rationale: { type: ["string", "null"] },
    },
  },
} as const;

/**
 * Validate the judge's JSON AND enforce cross-field rules:
 * - match must name an existing canonical key; the stored weight is copied
 *   verbatim (the model's weight is never trusted for matches);
 * - novel must carry an integer weight 1–100;
 * - incorrect must carry weight 0 and null matched_key.
 * Throws on any violation so the caller can allow a retry instead of
 * silently scoring the answer wrong.
 */
export function validateJudgeResponse(obj: unknown, key: AnswerEntry[]): JudgeResult {
  if (typeof obj !== "object" || obj === null) throw new Error("judge response must be an object");
  const o = obj as Record<string, unknown>;
  const verdict = o.verdict;
  if (verdict !== "match" && verdict !== "novel" && verdict !== "incorrect") {
    throw new Error("judge response: invalid verdict");
  }
  if (o.matched_key !== null && typeof o.matched_key !== "string") {
    throw new Error("judge response: matched_key must be string or null");
  }
  if (typeof o.weight !== "number" || !Number.isInteger(o.weight) || o.weight < 0 || o.weight > 100) {
    throw new Error("judge response: weight must be an integer 0–100");
  }
  if (o.rationale !== null && typeof o.rationale !== "string") {
    throw new Error("judge response: rationale must be string or null");
  }

  if (verdict === "match") {
    const norm = normalizeAnswer(String(o.matched_key ?? ""));
    const entry = key.find((e) => normalizeAnswer(e.answer) === norm);
    if (!entry) throw new Error("judge response: match names a key that does not exist");
    // Stored weight always wins — deterministic scoring is a hard requirement.
    return { verdict, matched_key: entry.answer, weight: entry.weight, rationale: (o.rationale as string | null) ?? null };
  }
  if (verdict === "novel") {
    if (o.weight < 1) throw new Error("judge response: novel answer needs weight 1–100");
    return { verdict, matched_key: null, weight: o.weight, rationale: (o.rationale as string | null) ?? null };
  }
  if (o.weight !== 0) throw new Error("judge response: incorrect answer must have weight 0");
  return { verdict: "incorrect", matched_key: null, weight: 0, rationale: (o.rationale as string | null) ?? null };
}

export function judgeEnabled(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

let client: OpenAI | null = null;
function getClient(): OpenAI {
  if (!client) client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return client;
}

/** One judge call. Throws on API/parse/validation failure — caller must not cache failures. */
export async function judgeAnswer(question: Question, answer: string): Promise<JudgeResult> {
  const model = process.env.OPENAI_JUDGE_MODEL || "gpt-4o-mini";
  const completion = await getClient().chat.completions.create({
    model,
    temperature: 0,
    max_tokens: 300,
    response_format: { type: "json_schema", json_schema: JUDGE_RESPONSE_SCHEMA },
    messages: [
      { role: "system", content: JUDGE_SYSTEM_PROMPT },
      { role: "user", content: buildJudgeUserPrompt(question, answer) },
    ],
  });
  const content = completion.choices[0]?.message?.content;
  if (!content) throw new Error("judge returned empty content");
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("judge returned non-JSON content");
  }
  return validateJudgeResponse(parsed, question.answer_key);
}
