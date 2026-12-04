export type Difficulty = "student" | "foundation";
export type QuestionStatus = "draft" | "reviewed" | "live" | "rejected";
export type QuestionSource = "pdf_doc_id" | "llm" | "web" | "manual";

export interface AnswerEntry {
  /** Canonical answer, short noun phrase. */
  answer: string;
  /** True synonyms / abbreviations / common spellings. */
  aliases: string[];
  /** Rarity weight 1–100 = carrots awarded. Higher = rarer. */
  weight: number;
}

export interface CriticIssue {
  type: "ambiguity" | "incorrect_answer" | "unsupported" | "weight_implausible" | "other";
  detail: string;
}

export interface CriticResult {
  pass: boolean;
  issues: CriticIssue[];
  notes: string;
}

export interface Question {
  id: string;
  prompt_text: string;
  topic: string;
  subtopic?: string;
  source: QuestionSource;
  source_ref?: string | null;
  difficulty: Difficulty;
  answer_key: AnswerEntry[];
  judge_rubric?: string | null;
  status: QuestionStatus;
  evidence?: string | null;
  critic_notes?: CriticResult | null;
  last_used_date?: string | null;
}

/** What the client is allowed to see before answering. Never includes the key. */
export interface PublicQuestion {
  id: string;
  prompt_text: string;
  topic: string;
  difficulty: Difficulty;
}

export interface DailySet {
  date: string; // YYYY-MM-DD (UTC)
  question_ids: string[]; // ordered, length 7
}

export type JudgeVerdict = "match" | "novel" | "incorrect";

/** Uniform strict judge object (mirrors schemas/judge-response.schema.json). */
export interface JudgeResult {
  verdict: JudgeVerdict;
  matched_key: string | null;
  weight: number;
  rationale: string | null;
}

export interface RevealEntry {
  answer: string;
  weight: number;
}

export type AnswerVerdict = JudgeVerdict | "unavailable" | "already" | "skipped";

export interface AnswerResponse {
  verdict: AnswerVerdict;
  /** Carrots actually awarded by this call (0 for retries/already-solved). */
  carrots: number;
  matchedAnswer: string | null;
  weight: number;
  rationale: string | null;
  /** Other valid answers — only sent once the question is resolved. */
  reveal: RevealEntry[] | null;
  judgeUsed: boolean;
}

export interface DailyResponse {
  date: string;
  mode: "demo" | "live";
  judgeEnabled: boolean;
  bank: { questions: number; topics: number };
  questions: PublicQuestion[];
}
