import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getStore } from "@/lib/store";
import { supabaseConfigured } from "@/lib/supabase";
import { validateAnswerEntry, validateQuestion } from "@/lib/validate";
import type { AnswerEntry, Question, QuestionStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Human approval gate. Every question needs a human; critic pass ≠ approval. */
function authorized(req: Request): boolean {
  const token = process.env.REVIEW_TOKEN;
  if (!token) return false;
  const header = req.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(provided);
  const b = Buffer.from(token);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function gateError(): NextResponse | null {
  if (!process.env.REVIEW_TOKEN) {
    return NextResponse.json({ error: "REVIEW_TOKEN is not configured on the server." }, { status: 503 });
  }
  if (!supabaseConfigured()) {
    return NextResponse.json(
      { error: "The review pipeline requires Supabase. Run supabase/schema.sql and set the env vars (see README)." },
      { status: 503 },
    );
  }
  return null;
}

export async function GET(req: Request) {
  const gate = gateError();
  if (gate) return gate;
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const status = (url.searchParams.get("status") ?? "draft") as QuestionStatus;
  if (!["draft", "reviewed", "live", "rejected"].includes(status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }
  try {
    const questions = await getStore().listQuestionsByStatus(status);
    return NextResponse.json({ questions });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to list" }, { status: 500 });
  }
}

interface PatchBody {
  id?: unknown;
  action?: unknown;
  patch?: {
    prompt_text?: unknown;
    difficulty?: unknown;
    judge_rubric?: unknown;
    answer_key?: unknown;
  };
}

export async function POST(req: Request) {
  const gate = gateError();
  if (gate) return gate;
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: PatchBody;
  try {
    body = (await req.json()) as PatchBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const id = typeof body.id === "string" ? body.id : "";
  const action = body.action;
  if (!id || (action !== "approve" && action !== "reject" && action !== "edit")) {
    return NextResponse.json({ error: "id and action (approve|reject|edit) required" }, { status: 400 });
  }

  const store = getStore();
  try {
    const existing = await store.getQuestionById(id);
    if (!existing) return NextResponse.json({ error: "Unknown question" }, { status: 404 });

    if (action === "approve" || action === "reject") {
      const updated = await store.updateQuestion(id, {
        status: action === "approve" ? "live" : "rejected",
      } as Partial<Question>);
      return NextResponse.json({ question: updated });
    }

    // edit: validate the patched fields before writing.
    const patch: Partial<Question> = {};
    const p = body.patch ?? {};
    if (typeof p.prompt_text === "string") patch.prompt_text = p.prompt_text;
    if (p.difficulty === "student" || p.difficulty === "foundation") patch.difficulty = p.difficulty;
    if (typeof p.judge_rubric === "string" || p.judge_rubric === null) {
      patch.judge_rubric = p.judge_rubric as string | null;
    }
    if (Array.isArray(p.answer_key)) {
      p.answer_key.forEach((e, i) => validateAnswerEntry(e, `answer_key[${i}]`));
      patch.answer_key = p.answer_key as AnswerEntry[];
    }
    const merged = { ...existing, ...patch };
    validateQuestion(merged);
    const updated = await store.updateQuestion(id, patch);
    return NextResponse.json({ question: updated });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Update failed" }, { status: 400 });
  }
}
