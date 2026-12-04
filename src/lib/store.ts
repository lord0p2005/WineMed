/**
 * Storage abstraction with two implementations:
 * - MemoryStore (demo): zero-setup, in-process. Daily selection is a pure
 *   function of the date, so restarts cannot change the day's set. Judge cache
 *   and solve registry live in memory (fine for a private demo; see README).
 * - SupabaseStore (live): persisted daily sets, judge cache, solve registry,
 *   answer observations (future live-rarity mode) and the review pipeline.
 */
import type { DailySet, JudgeResult, Question, QuestionStatus } from "./types";
import { seedQuestions } from "./questions";
import { getSupabase, supabaseConfigured } from "./supabase";
import { validateQuestion } from "./validate";

export interface Store {
  readonly mode: "demo" | "live";
  getEligibleQuestions(): Promise<Question[]>;
  getQuestionById(id: string): Promise<Question | null>;
  getDailySet(date: string): Promise<DailySet | null>;
  /** Insert-if-absent; returns the canonical persisted set (race-safe). */
  persistDailySet(date: string, ids: string[]): Promise<DailySet>;
  markUsed(ids: string[], date: string): Promise<void>;
  getCachedVerdict(questionId: string, normalized: string): Promise<JudgeResult | null>;
  /** Insert-if-absent; on conflict returns the EXISTING entry (determinism). */
  putCachedVerdict(questionId: string, normalized: string, result: JudgeResult): Promise<JudgeResult>;
  recordObservation(questionId: string, normalized: string): Promise<void>;
  isSolved(session: string, date: string, questionId: string): Promise<boolean>;
  /** Returns false when already solved — prevents double awarding. */
  markSolved(session: string, date: string, questionId: string, weight: number): Promise<boolean>;
  listQuestionsByStatus(status: QuestionStatus): Promise<Question[]>;
  updateQuestion(id: string, patch: Partial<Question>): Promise<Question>;
}

/* ── Demo (in-memory) ─────────────────────────────────────────────── */

class MemoryStore implements Store {
  readonly mode = "demo" as const;
  dailySets = new Map<string, DailySet>();
  judgeCache = new Map<string, JudgeResult>();
  solves = new Map<string, number>();
  observations = new Map<string, number>();

  async getEligibleQuestions(): Promise<Question[]> {
    return seedQuestions().filter((q) => q.status !== "rejected");
  }
  async getQuestionById(id: string): Promise<Question | null> {
    return seedQuestions().find((q) => q.id === id) ?? null;
  }
  async getDailySet(date: string): Promise<DailySet | null> {
    return this.dailySets.get(date) ?? null;
  }
  async persistDailySet(date: string, ids: string[]): Promise<DailySet> {
    const existing = this.dailySets.get(date);
    if (existing) return existing;
    const set: DailySet = { date, question_ids: ids };
    this.dailySets.set(date, set);
    return set;
  }
  async markUsed(): Promise<void> {
    // Demo selection is purely date-seeded; last_used is not consulted.
  }
  async getCachedVerdict(qid: string, norm: string): Promise<JudgeResult | null> {
    return this.judgeCache.get(`${qid}::${norm}`) ?? null;
  }
  async putCachedVerdict(qid: string, norm: string, result: JudgeResult): Promise<JudgeResult> {
    const key = `${qid}::${norm}`;
    const existing = this.judgeCache.get(key);
    if (existing) return existing;
    this.judgeCache.set(key, result);
    return result;
  }
  async recordObservation(qid: string, norm: string): Promise<void> {
    const key = `${qid}::${norm}`;
    this.observations.set(key, (this.observations.get(key) ?? 0) + 1);
  }
  async isSolved(session: string, date: string, qid: string): Promise<boolean> {
    return this.solves.has(`${session}:${date}:${qid}`);
  }
  async markSolved(session: string, date: string, qid: string, weight: number): Promise<boolean> {
    const key = `${session}:${date}:${qid}`;
    if (this.solves.has(key)) return false;
    this.solves.set(key, weight);
    return true;
  }
  async listQuestionsByStatus(status: QuestionStatus): Promise<Question[]> {
    return seedQuestions().filter((q) => q.status === status);
  }
  async updateQuestion(): Promise<Question> {
    throw new Error("Review requires Supabase — see README (demo mode is read-only).");
  }
}

/* ── Live (Supabase) ──────────────────────────────────────────────── */

type Row = Record<string, unknown>;

function rowToQuestion(r: Row): Question {
  const q = {
    id: r.id,
    prompt_text: r.prompt_text,
    topic: r.topic,
    subtopic: r.subtopic ?? undefined,
    source: r.source,
    source_ref: r.source_ref ?? null,
    difficulty: r.difficulty,
    answer_key: r.answer_key,
    judge_rubric: r.judge_rubric ?? null,
    status: r.status,
    evidence: r.evidence ?? null,
    critic_notes: r.critic_notes ?? null,
    last_used_date: r.last_used_date ?? null,
  };
  validateQuestion(q);
  return q;
}

class SupabaseStore implements Store {
  readonly mode = "live" as const;
  private sb() {
    const client = getSupabase();
    if (!client) throw new Error("Supabase not configured");
    return client;
  }
  async getEligibleQuestions(): Promise<Question[]> {
    const { data, error } = await this.sb().from("questions").select("*").eq("status", "live");
    if (error) throw new Error(error.message);
    return (data ?? []).map(rowToQuestion);
  }
  async getQuestionById(id: string): Promise<Question | null> {
    const { data, error } = await this.sb().from("questions").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? rowToQuestion(data) : null;
  }
  async getDailySet(date: string): Promise<DailySet | null> {
    const { data, error } = await this.sb().from("daily_sets").select("*").eq("date", date).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? { date: data.date, question_ids: data.question_ids } : null;
  }
  async persistDailySet(date: string, ids: string[]): Promise<DailySet> {
    const sb = this.sb();
    const { error } = await sb
      .from("daily_sets")
      .upsert({ date, question_ids: ids }, { onConflict: "date", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
    const { data, error: readErr } = await sb.from("daily_sets").select("*").eq("date", date).single();
    if (readErr) throw new Error(readErr.message);
    return { date: data.date, question_ids: data.question_ids };
  }
  async markUsed(ids: string[], date: string): Promise<void> {
    const { error } = await this.sb().from("questions").update({ last_used_date: date }).in("id", ids);
    if (error) throw new Error(error.message);
  }
  async getCachedVerdict(qid: string, norm: string): Promise<JudgeResult | null> {
    const { data, error } = await this.sb()
      .from("judge_cache")
      .select("*")
      .eq("question_id", qid)
      .eq("normalized_answer", norm)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      verdict: data.verdict,
      matched_key: data.matched_key ?? null,
      weight: data.weight,
      rationale: data.rationale ?? null,
    };
  }
  async putCachedVerdict(qid: string, norm: string, result: JudgeResult): Promise<JudgeResult> {
    const sb = this.sb();
    const { error } = await sb.from("judge_cache").upsert(
      {
        question_id: qid,
        normalized_answer: norm,
        verdict: result.verdict,
        matched_key: result.matched_key,
        weight: result.weight,
        rationale: result.rationale,
      },
      { onConflict: "question_id,normalized_answer", ignoreDuplicates: true },
    );
    if (error) throw new Error(error.message);
    const existing = await this.getCachedVerdict(qid, norm);
    if (!existing) throw new Error("judge cache write failed");
    return existing;
  }
  async recordObservation(qid: string, norm: string): Promise<void> {
    // Future live-rarity mode consumes these counts; MVP only records them.
    const { error } = await this.sb().rpc("record_answer_observation", {
      p_question_id: qid,
      p_normalized: norm,
    });
    if (error) throw new Error(error.message);
  }
  async isSolved(session: string, date: string, qid: string): Promise<boolean> {
    const { data, error } = await this.sb()
      .from("game_solves")
      .select("question_id")
      .eq("session_id", session)
      .eq("game_date", date)
      .eq("question_id", qid)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return Boolean(data);
  }
  async markSolved(session: string, date: string, qid: string, weight: number): Promise<boolean> {
    const { error } = await this.sb()
      .from("game_solves")
      .insert({ session_id: session, game_date: date, question_id: qid, weight });
    if (error) {
      if (error.code === "23505") return false; // unique violation → already solved
      throw new Error(error.message);
    }
    return true;
  }
  async listQuestionsByStatus(status: QuestionStatus): Promise<Question[]> {
    const { data, error } = await this.sb()
      .from("questions")
      .select("*")
      .eq("status", status)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map(rowToQuestion);
  }
  async updateQuestion(id: string, patch: Partial<Question>): Promise<Question> {
    const { data, error } = await this.sb().from("questions").update(patch).eq("id", id).select("*").single();
    if (error) throw new Error(error.message);
    return rowToQuestion(data);
  }
}

/* ── Singleton selection ──────────────────────────────────────────── */

const g = globalThis as unknown as { __medroundMemoryStore?: MemoryStore };

export function getStore(): Store {
  if (supabaseConfigured()) return new SupabaseStore();
  if (!g.__medroundMemoryStore) g.__medroundMemoryStore = new MemoryStore();
  return g.__medroundMemoryStore;
}
