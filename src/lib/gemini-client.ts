/**
 * Browser Gemini client for the static (GitHub Pages) build.
 *
 * One call makes the whole day's round: 7 open-ended prompts, each with its own
 * answer key (canonical answer + aliases + rarity weight). The model answers as
 * strict JSON via responseSchema, and every field is checked before the round is
 * used. A bad reply throws — the caller falls back to the built-in bank instead
 * of showing a broken round.
 *
 * Security: the API key is the player's own key, stored in this browser only.
 * Anyone with access to this browser can read it, and the generated keys are
 * visible in the page. Use a key you can delete.
 */
import type { AnswerEntry, Difficulty, Question } from "./types";
import { QUESTIONS_PER_DAY } from "./constants";
import { normalizeAnswer } from "./normalize";
import { validateQuestion } from "./validate";

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export interface GeminiConfig {
  apiKey: string;
  model: string;
}

export interface GenerateOptions {
  /** Prompts from earlier days. The model must not repeat them. */
  avoidPrompts?: string[];
  /** Request timeout in ms (default 45 s — 7 questions take a few seconds). */
  timeoutMs?: number;
}

export const GENERATION_SYSTEM_PROMPT = `You write questions for Medround, a daily medical trivia game for early-clinical medical students. You always return exactly ${QUESTIONS_PER_DAY} questions in one JSON object.

Rules for every question:
- Open-ended with a short, specific answer (a sign, diagnosis, drug, value or mechanism). Never yes/no, never multiple choice, never a list of "which of the following".
- Medically correct at early-clinical level and unambiguous: exactly one best answer, and the prompt must make clear what it asks for.
- Vary the topic across the set (for example cardiology, respiratory, pharmacology, endocrinology, neurology, gastroenterology, renal, haematology, infectious disease).
- Difficulty is "student" for classic exam-level facts, "foundation" for a slightly deeper mechanism or next step.
- Give 3 to 6 answer-key entries. Each entry is one acceptable answer concept: the canonical answer plus true synonyms, abbreviations and common spellings in "aliases". Do not put a wrong answer in the key, and do not make two entries mean the same thing.
- weight is the rarity: an integer 1-100 and the number of carrots the answer earns. Common textbook answers 5-25, less common 30-55, rare 60-90.
- judge_rubric is one short sentence that says which answer is required and what is too vague.
- Do not repeat a prompt from the list of recent prompts you are given. Do not use patient-identifiable data. This is education, not clinical advice.
Output JSON only, matching the given schema.`;

export const GEMINI_QUESTIONS_SCHEMA = {
  type: "OBJECT",
  properties: {
    questions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          prompt_text: { type: "STRING" },
          topic: { type: "STRING" },
          difficulty: { type: "STRING", enum: ["student", "foundation"] },
          judge_rubric: { type: "STRING", nullable: true },
          answer_key: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                answer: { type: "STRING" },
                aliases: { type: "ARRAY", items: { type: "STRING" } },
                weight: { type: "INTEGER" },
              },
              required: ["answer", "aliases", "weight"],
              propertyOrdering: ["answer", "aliases", "weight"],
            },
          },
        },
        required: ["prompt_text", "topic", "difficulty", "answer_key"],
        propertyOrdering: ["prompt_text", "topic", "difficulty", "judge_rubric", "answer_key"],
      },
    },
  },
  required: ["questions"],
  propertyOrdering: ["questions"],
} as const;

export function buildGenerationPrompt(date: string, avoidPrompts: string[] = []): string {
  const recent = avoidPrompts.slice(0, 21);
  return [
    `GAME DATE: ${date} (UTC)`,
    `Write ${QUESTIONS_PER_DAY} new questions for today's round.`,
    recent.length
      ? `DO NOT REPEAT ANY OF THESE RECENT PROMPTS:\n${recent.map((p) => `- ${p}`).join("\n")}`
      : "There are no recent prompts to avoid.",
    "Output JSON only.",
  ].join("\n");
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function clampWeight(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const weight = Math.round(value);
  if (weight < 1) return null; // 0 or negative is a broken entry, not a 1
  return Math.min(100, weight);
}

function cleanKey(raw: unknown): AnswerEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: AnswerEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const o = item as Record<string, unknown>;
    const answer = text(o.answer).slice(0, 80);
    const weight = clampWeight(o.weight);
    if (answer.length < 2 || weight === null) continue;
    const canonical = normalizeAnswer(answer);
    if (!canonical || seen.has(canonical)) continue;
    seen.add(canonical);
    const aliases: string[] = [];
    if (Array.isArray(o.aliases)) {
      for (const alias of o.aliases) {
        const a = text(alias).slice(0, 80);
        if (a.length < 2) continue;
        const norm = normalizeAnswer(a);
        if (!norm || seen.has(norm)) continue;
        seen.add(norm);
        aliases.push(a);
      }
    }
    entries.push({ answer, aliases, weight });
  }
  return entries;
}

/**
 * Validate the model's JSON and turn it into bank-format questions.
 * Throws with a readable message on any rule break, so the caller can fall back.
 */
export function parseGeneratedQuestions(payload: unknown, date: string): Question[] {
  if (typeof payload !== "object" || payload === null) {
    throw new Error("Gemini returned no JSON object.");
  }
  const list = (payload as { questions?: unknown }).questions;
  if (!Array.isArray(list)) throw new Error("Gemini returned no questions array.");
  if (list.length !== QUESTIONS_PER_DAY) {
    throw new Error(`Gemini returned ${list.length} questions instead of ${QUESTIONS_PER_DAY}.`);
  }

  const seenPrompts = new Set<string>();
  const questions: Question[] = [];

  list.forEach((raw, index) => {
    const where = `Question ${index + 1}`;
    if (typeof raw !== "object" || raw === null) throw new Error(`${where} is not an object.`);
    const o = raw as Record<string, unknown>;

    const promptText = text(o.prompt_text).slice(0, 300);
    if (promptText.length < 10) throw new Error(`${where} has no usable prompt.`);
    const promptNorm = normalizeAnswer(promptText);
    if (!promptNorm) throw new Error(`${where} has no usable prompt.`);
    if (seenPrompts.has(promptNorm)) throw new Error(`${where} repeats another prompt.`);
    seenPrompts.add(promptNorm);

    const topic = (text(o.topic) || "general").slice(0, 32);
    const difficulty: Difficulty = o.difficulty === "foundation" ? "foundation" : "student";
    const answerKey = cleanKey(o.answer_key);
    if (answerKey.length < 3) throw new Error(`${where} needs at least 3 answers in its key.`);
    answerKey.sort((a, b) => b.weight - a.weight);

    const question: Question = {
      id: `g-${date}-${index + 1}`,
      prompt_text: promptText,
      topic,
      source: "llm",
      difficulty,
      answer_key: answerKey,
      judge_rubric: text(o.judge_rubric) || null,
      status: "live",
      evidence: null,
      critic_notes: null,
      last_used_date: date,
    };
    validateQuestion(question);
    questions.push(question);
  });

  return questions;
}

async function errorDetail(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: { message?: string } };
    return data.error?.message?.slice(0, 200) ?? "";
  } catch {
    return "";
  }
}

function replyText(data: unknown): string | null {
  const candidates = (data as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null)?.candidates;
  const parts = candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  const joined = parts.map((p) => p.text ?? "").join("").trim();
  return joined || null;
}

/** One Gemini call that returns the whole day's 7 questions. */
export async function generateQuestions(
  cfg: GeminiConfig,
  date: string,
  opts: GenerateOptions = {},
): Promise<Question[]> {
  const apiKey = cfg.apiKey.trim();
  if (!apiKey) throw new Error("Add a Gemini API key first.");
  const model = cfg.model.trim() || "gemini-2.5-flash";

  const res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: GENERATION_SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: buildGenerationPrompt(date, opts.avoidPrompts) }] }],
      generationConfig: {
        temperature: 0.9,
        maxOutputTokens: 4096,
        responseMimeType: "application/json",
        responseSchema: GEMINI_QUESTIONS_SCHEMA,
      },
    }),
  });

  if (!res.ok) {
    if (res.status === 400 || res.status === 403) {
      throw new Error("Gemini rejected the API key or the model. Check the key in settings.");
    }
    if (res.status === 429) {
      throw new Error("Gemini rate limit reached. Wait a minute, then try again.");
    }
    if (res.status >= 500) {
      throw new Error("Gemini is busy right now. Try again in a moment.");
    }
    const detail = await errorDetail(res);
    throw new Error(`Gemini error ${res.status}${detail ? `: ${detail}` : ""}`);
  }

  const data = (await res.json()) as unknown;
  const body = replyText(data);
  if (!body) throw new Error("Gemini returned an empty reply.");

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error("Gemini returned text that is not JSON.");
  }
  return parseGeneratedQuestions(parsed, date);
}

export { GEMINI_BASE };
