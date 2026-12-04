"use client";

import { useCallback, useEffect, useState } from "react";
import type { AnswerEntry, Question, QuestionStatus } from "@/lib/types";

/**
 * Minimal human-review queue (critical guardrail: every question needs a human).
 * Requires Supabase + REVIEW_TOKEN on the server. ~5–15 min/day workflow:
 * flagged drafts first, edit prompt/key/weights inline, approve or reject.
 */
export default function ReviewPage() {
  const [token, setToken] = useState("");
  const [authed, setAuthed] = useState(false);
  const [status, setStatus] = useState<QuestionStatus>("draft");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const saved = sessionStorage.getItem("medround-review-token");
    if (saved) {
      setToken(saved);
      setAuthed(true);
    }
  }, []);

  const load = useCallback(
    async (t: string, s: QuestionStatus) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/review?status=${s}`, { headers: { Authorization: `Bearer ${t}` } });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load queue");
        setQuestions(data.questions as Question[]);
        setAuthed(true);
        sessionStorage.setItem("medround-review-token", t);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load queue");
        setAuthed(false);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (authed && token) void load(token, status);
  }, [authed, token, status, load]);

  async function act(id: string, action: "approve" | "reject" | "edit", patch?: Record<string, unknown>) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id, action, patch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Action failed");
      setNotice(action === "edit" ? `Saved ${id}.` : `${id} ${action === "approve" ? "approved → live" : "rejected"}.`);
      setQuestions((qs) => qs.filter((q) => q.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    }
  }

  if (!authed) {
    return (
      <div className="mx-auto max-w-md py-16">
        <h1 className="text-2xl font-extrabold">🔐 Question review</h1>
        <p className="mt-2 text-sm text-ink-soft">
          Human approval gate. Enter the server's REVIEW_TOKEN. Requires Supabase to be configured (see README).
        </p>
        <form
          className="mt-5 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (token.trim()) void load(token.trim(), status);
          }}
        >
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="REVIEW_TOKEN"
            className="w-full rounded-2xl border-2 border-ink/15 bg-paper px-4 py-3 font-semibold outline-none focus:border-carrot"
          />
          <button className="w-full rounded-2xl bg-carrot px-5 py-3 font-extrabold text-white hover:bg-carrot-deep">
            Open queue
          </button>
        </form>
        {error && <p className="mt-4 rounded-xl bg-berry-soft px-3 py-2 text-sm font-semibold text-berry">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold">🩺 Review queue</h1>
        <div className="flex gap-2">
          {(["draft", "live", "rejected"] as QuestionStatus[]).map((s) => (
            <button
              key={s}
              onClick={() => setStatus(s)}
              className={`rounded-full px-4 py-1.5 text-sm font-bold capitalize ${
                status === s ? "bg-ink text-white" : "bg-ink/5 text-ink-soft hover:bg-ink/10"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </header>

      <p className="text-xs text-ink-soft">
        Every question requires human approval — a critic pass is not approval. Approving sets status to <b>live</b>.
      </p>

      {notice && <p className="rounded-xl bg-mint-soft px-3 py-2 text-sm font-semibold text-ink">{notice}</p>}
      {error && <p className="rounded-xl bg-berry-soft px-3 py-2 text-sm font-semibold text-berry">{error}</p>}
      {loading && <p className="text-sm text-ink-soft">Loading…</p>}
      {!loading && questions.length === 0 && (
        <p className="rounded-2xl border border-ink/10 bg-paper p-6 text-center text-sm text-ink-soft">
          Queue empty. Import drafts with <code>npm run import-seed</code> or the ingest CLI.
        </p>
      )}

      {questions.map((q) => (
        <ReviewCard key={q.id} question={q} onAct={act} />
      ))}
    </div>
  );
}

function ReviewCard({
  question,
  onAct,
}: {
  question: Question;
  onAct: (id: string, action: "approve" | "reject" | "edit", patch?: Record<string, unknown>) => Promise<void>;
}) {
  const [prompt, setPrompt] = useState(question.prompt_text);
  const [difficulty, setDifficulty] = useState(question.difficulty);
  const [rubric, setRubric] = useState(question.judge_rubric ?? "");
  const [key, setKey] = useState<AnswerEntry[]>(question.answer_key.map((e) => ({ ...e, aliases: [...e.aliases] })));
  const [busy, setBusy] = useState(false);

  async function run(action: "approve" | "reject" | "edit") {
    setBusy(true);
    try {
      await onAct(
        question.id,
        action,
        action === "edit" ? { prompt_text: prompt, difficulty, judge_rubric: rubric || null, answer_key: key } : undefined,
      );
    } finally {
      setBusy(false);
    }
  }

  const critic = question.critic_notes;
  return (
    <article className="space-y-3 rounded-3xl border border-ink/10 bg-paper p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
        <span className="rounded-full bg-ink/5 px-2.5 py-1">{question.id}</span>
        <span className="rounded-full bg-carrot-soft px-2.5 py-1 text-carrot-deep">{question.topic}</span>
        <span className="rounded-full bg-ink/5 px-2.5 py-1">{question.source}</span>
        {question.source_ref && <span className="text-ink-soft">{question.source_ref}</span>}
        {critic && (
          <span className={`rounded-full px-2.5 py-1 ${critic.pass ? "bg-mint-soft text-ink" : "bg-berry-soft text-berry"}`}>
            critic: {critic.pass ? "pass" : "FLAGGED"}
          </span>
        )}
      </div>

      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={2}
        className="w-full rounded-xl border-2 border-ink/10 bg-cream px-3 py-2 text-base font-bold outline-none focus:border-carrot"
      />

      <div className="flex items-center gap-3 text-sm">
        <label className="font-bold text-ink-soft">Difficulty</label>
        <select
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value as "student" | "foundation")}
          className="rounded-lg border border-ink/15 bg-paper px-2 py-1 font-semibold"
        >
          <option value="student">student</option>
          <option value="foundation">foundation</option>
        </select>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">Answer key (answer · aliases · weight 1–100)</p>
        {key.map((entry, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_64px] gap-2">
            <input
              value={entry.answer}
              onChange={(e) => setKey(key.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)))}
              className="rounded-lg border border-ink/15 bg-cream px-2 py-1.5 text-sm font-semibold"
            />
            <input
              value={entry.aliases.join(", ")}
              onChange={(e) =>
                setKey(key.map((x, j) => (j === i ? { ...x, aliases: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) } : x)))
              }
              placeholder="aliases, comma separated"
              className="rounded-lg border border-ink/15 bg-cream px-2 py-1.5 text-sm"
            />
            <input
              type="number"
              min={1}
              max={100}
              value={entry.weight}
              onChange={(e) =>
                setKey(key.map((x, j) => (j === i ? { ...x, weight: Math.max(1, Math.min(100, Number(e.target.value) || 1)) } : x)))
              }
              className="rounded-lg border border-ink/15 bg-cream px-2 py-1.5 text-sm font-bold"
            />
          </div>
        ))}
      </div>

      <textarea
        value={rubric}
        onChange={(e) => setRubric(e.target.value)}
        rows={2}
        placeholder="Judge rubric (what to accept / reject)"
        className="w-full rounded-xl border border-ink/10 bg-cream px-3 py-2 text-sm outline-none focus:border-carrot"
      />

      {critic && !critic.pass && (
        <ul className="space-y-1 rounded-xl bg-berry-soft px-3 py-2 text-xs font-semibold text-berry">
          {critic.issues.map((issue, i) => (
            <li key={i}>• {issue.type}: {issue.detail}</li>
          ))}
        </ul>
      )}
      {question.evidence && (
        <blockquote className="rounded-xl bg-ink/5 px-3 py-2 text-xs italic text-ink-soft">“{question.evidence}”</blockquote>
      )}

      <div className="flex gap-2">
        <button
          onClick={() => void run("approve")}
          disabled={busy}
          className="flex-1 rounded-xl bg-mint px-4 py-2.5 font-extrabold text-white hover:opacity-90 disabled:opacity-40"
        >
          ✓ Approve → live
        </button>
        <button
          onClick={() => void run("edit")}
          disabled={busy}
          className="rounded-xl bg-ink/10 px-4 py-2.5 font-bold hover:bg-ink/15 disabled:opacity-40"
        >
          Save edits
        </button>
        <button
          onClick={() => void run("reject")}
          disabled={busy}
          className="rounded-xl bg-berry-soft px-4 py-2.5 font-bold text-berry hover:bg-berry/20 disabled:opacity-40"
        >
          ✗ Reject
        </button>
      </div>
    </article>
  );
}
