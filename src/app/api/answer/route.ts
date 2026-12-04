import { NextResponse } from "next/server";
import { getDaily } from "@/lib/daily-service";
import { todayUTC } from "@/lib/daily";
import { getStore } from "@/lib/store";
import { getSessionId, rateLimit } from "@/lib/session";
import { matchAnswerKey, revealKey } from "@/lib/scoring";
import { normalizeAnswer } from "@/lib/normalize";
import { judgeAnswer, judgeEnabled } from "@/lib/judge";
import { MAX_ANSWER_LENGTH } from "@/lib/constants";
import type { AnswerResponse, JudgeResult, Question } from "@/lib/types";

export const dynamic = "force-dynamic";

interface Body {
  questionId?: unknown;
  answer?: unknown;
  skip?: unknown;
}

function json(body: AnswerResponse, status = 200) {
  return NextResponse.json(body, { status });
}

/**
 * Hybrid scoring (exact brief):
 * normalize → key/alias match (stored weight) → fuzzy spelling →
 * judge cache → temperature-0 LLM judge (validated, cached) → award.
 * Judge failures are NEVER silently scored wrong; the player may retry.
 */
export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const questionId = typeof body.questionId === "string" ? body.questionId : "";
  const skip = body.skip === true;
  const rawAnswer = typeof body.answer === "string" ? body.answer : "";
  if (!questionId) return NextResponse.json({ error: "questionId required" }, { status: 400 });
  if (!skip && (!rawAnswer.trim() || rawAnswer.length > MAX_ANSWER_LENGTH)) {
    return NextResponse.json({ error: `answer must be 1–${MAX_ANSWER_LENGTH} characters` }, { status: 400 });
  }

  const session = await getSessionId();
  if (!rateLimit(session)) {
    return NextResponse.json({ error: "Too many answers — wait a minute and try again." }, { status: 429 });
  }

  const date = todayUTC();
  let daily;
  try {
    daily = await getDaily(date);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Daily set unavailable";
    return NextResponse.json({ error: message }, { status: 503 });
  }
  if (!daily.questions.some((q) => q.id === questionId)) {
    return NextResponse.json({ error: "Question is not in today's set" }, { status: 400 });
  }

  const store = getStore();
  const question = await store.getQuestionById(questionId);
  if (!question) return NextResponse.json({ error: "Unknown question" }, { status: 400 });

  const already = await store.isSolved(session, date, questionId);

  // Skip / reveal: resolves the question for 0 carrots, no retries afterwards.
  if (skip) {
    if (!already) await store.markSolved(session, date, questionId, 0);
    return json({
      verdict: already ? "already" : "skipped",
      carrots: 0,
      matchedAnswer: null,
      weight: 0,
      rationale: null,
      reveal: revealKey(question.answer_key),
      judgeUsed: false,
    });
  }

  if (already) {
    return json({
      verdict: "already",
      carrots: 0,
      matchedAnswer: null,
      weight: 0,
      rationale: "Already resolved today.",
      reveal: revealKey(question.answer_key),
      judgeUsed: false,
    });
  }

  const normalized = normalizeAnswer(rawAnswer);

  // 1) Key / alias / fuzzy match — stored weight always wins.
  const keyMatch = matchAnswerKey(rawAnswer, question.answer_key);
  if (keyMatch) {
    const awarded = await store.markSolved(session, date, questionId, keyMatch.entry.weight);
    void store.recordObservation(questionId, normalized).catch(() => {});
    return json({
      verdict: "match",
      carrots: awarded ? keyMatch.entry.weight : 0,
      matchedAnswer: keyMatch.entry.answer,
      weight: keyMatch.entry.weight,
      rationale: null,
      reveal: revealKey(question.answer_key),
      judgeUsed: false,
    });
  }

  // 2) Cached judge verdict — deterministic and cheap.
  const cached = await store.getCachedVerdict(questionId, normalized);
  if (cached) return applyVerdict(cached, question, session, date, questionId, normalized, store, false);

  // 3) Live judge (temperature 0). Without a key, say so honestly.
  if (!judgeEnabled()) {
    return json({
      verdict: "unavailable",
      carrots: 0,
      matchedAnswer: null,
      weight: 0,
      rationale: "The AI judge is offline in this demo, so only answer-key matches are recognized. Try a synonym, or reveal & skip.",
      reveal: null,
      judgeUsed: false,
    });
  }

  let result: JudgeResult;
  try {
    result = await judgeAnswer(question, rawAnswer.trim());
  } catch {
    // Never silently mark wrong on judge failure — allow retry.
    return json({
      verdict: "unavailable",
      carrots: 0,
      matchedAnswer: null,
      weight: 0,
      rationale: "The answer judge could not be reached. Your answer was not scored — please try again.",
      reveal: null,
      judgeUsed: false,
    });
  }

  // Cache insert-if-absent; on conflict the existing entry wins (determinism).
  const canonical = await store.putCachedVerdict(questionId, normalized, result);
  return applyVerdict(canonical, question, session, date, questionId, normalized, store, true);
}

async function applyVerdict(
  result: JudgeResult,
  question: Question,
  session: string,
  date: string,
  questionId: string,
  normalized: string,
  store: ReturnType<typeof getStore>,
  judgeUsed: boolean,
) {
  if (result.verdict === "incorrect") {
    // Cache incorrect verdicts too, but do NOT resolve the question — retries allowed.
    return json({
      verdict: "incorrect",
      carrots: 0,
      matchedAnswer: null,
      weight: 0,
      rationale: result.rationale,
      reveal: null,
      judgeUsed,
    });
  }
  const awarded = await store.markSolved(session, date, questionId, result.weight);
  void store.recordObservation(questionId, normalized).catch(() => {});
  return json({
    verdict: result.verdict,
    carrots: awarded ? result.weight : 0,
    matchedAnswer: result.matched_key,
    weight: result.weight,
    rationale: result.rationale,
    reveal: revealKey(question.answer_key),
    judgeUsed,
  });
}
