/**
 * LLM answer judge (step 4) — Google Gemini.
 * Temperature 0, structured JSON via responseSchema, cross-field validation.
 * The prompt is shared by the server route and the static GitHub Pages build.
 * On the static site the key lives in the player's browser (see settings.ts).
 *
 * Env (server mode): GEMINI_API_KEY (or GOOGLE_API_KEY), GEMINI_JUDGE_MODEL
 * (default gemini-2.5-flash).
 */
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

/** Gemini responseSchema (OpenAPI subset: uppercase types, nullable flag). */
export const GEMINI_JUDGE_SCHEMA = {
  type: "OBJECT",
  properties: {
    verdict: { type: "STRING", enum: ["match", "novel", "incorrect"] },
    matched_key: { type: "STRING", nullable: true },
    weight: { type: "INTEGER" },
    rationale: { type: "STRING", nullable: true },
  },
  required: ["verdict", "matched_key", "weight", "rationale"],
  propertyOrdering: ["verdict", "matched_key", "weight", "rationale"],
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

function apiKey(): string | undefined {
  return process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
}

export function judgeEnabled(): boolean {
  return Boolean(apiKey());
}

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/** One judge call with an explicit key (used by the static build). */
export async function judgeWithKey(
  cfg: { apiKey: string; model?: string },
  question: Question,
  answer: string,
): Promise<JudgeResult> {
  const key = cfg.apiKey.trim();
  if (!key) throw new Error("No Gemini API key");
  const model = cfg.model?.trim() || "gemini-2.5-flash";

  const res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    signal: AbortSignal.timeout(20_000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: JUDGE_SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: buildJudgeUserPrompt(question, answer) }] }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 300,
        responseMimeType: "application/json",
        responseSchema: GEMINI_JUDGE_SCHEMA,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini judge HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  };
  const candidate = data.candidates?.[0];
  const text = candidate?.content?.parts?.map((p) => p.text ?? "").join("");
  if (!text) throw new Error("judge returned empty content");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("judge returned non-JSON content");
  }
  return validateJudgeResponse(parsed, question.answer_key);
}

/** Server-mode judge: reads the key from the environment. */
export async function judgeAnswer(question: Question, answer: string): Promise<JudgeResult> {
  const key = apiKey();
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  return judgeWithKey({ apiKey: key, model: process.env.GEMINI_JUDGE_MODEL }, question, answer);
}
