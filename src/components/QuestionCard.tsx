"use client";

import { useState } from "react";
import type { AnswerResponse, PublicQuestion } from "@/lib/types";
import type { DayResult } from "@/lib/player";

interface Props {
  index: number;
  total: number;
  question: PublicQuestion;
  result: DayResult | null;
  busy: boolean;
  isLast: boolean;
  onSubmit: (answer: string) => Promise<AnswerResponse>;
  onSkip: () => Promise<AnswerResponse>;
  onNext: () => void;
}

type Feedback = { kind: "wrong" | "unavailable" | "error"; text: string } | null;

export function QuestionCard({ index, total, question, result, busy, isLast, onSubmit, onSkip, onNext }: Props) {
  const [value, setValue] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [attempts, setAttempts] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);

  const resolved = result !== null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const answer = value.trim();
    if (!answer || busy || resolved) return;
    setFeedback(null);
    setAttempts((a) => a + 1);
    try {
      const resp = await onSubmit(answer);
      if (resp.verdict === "incorrect") {
        setFeedback({ kind: "wrong", text: resp.rationale || "Not quite — try again. The clock keeps running!" });
        setShakeKey((k) => k + 1);
      } else if (resp.verdict === "unavailable") {
        setFeedback({ kind: "unavailable", text: resp.rationale || "Couldn't verify that answer — try again." });
      } else {
        setValue("");
      }
    } catch {
      setFeedback({ kind: "error", text: "Something went wrong — your answer wasn't scored. Try again." });
    }
  }

  async function skip() {
    if (busy || resolved) return;
    setFeedback(null);
    try {
      await onSkip();
    } catch {
      setFeedback({ kind: "error", text: "Something went wrong — try again." });
    }
  }

  return (
    <section key={shakeKey} className={`animate-enter rounded-3xl border border-ink/10 bg-paper p-6 shadow-sm ${feedback?.kind === "wrong" ? "animate-shake" : ""}`}>
      <div className="mb-3 flex items-center justify-between text-xs font-bold uppercase tracking-wide text-ink-soft">
        <span>
          Prompt {index + 1} / {total}
        </span>
        <span className="flex gap-2">
          <span className="rounded-full bg-ink/5 px-2.5 py-1">{question.topic}</span>
          <span className="rounded-full bg-carrot-soft px-2.5 py-1 text-carrot-deep">
            {question.difficulty === "student" ? "🎓 student" : "🩺 foundation"}
          </span>
        </span>
      </div>

      <h2 className="mb-5 text-2xl font-extrabold leading-snug">{question.prompt_text}</h2>

      {!resolved && (
        <form onSubmit={submit} className="space-y-3">
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Type any valid answer…"
            maxLength={200}
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={busy}
            className="w-full rounded-2xl border-2 border-ink/15 bg-cream px-4 py-3.5 text-lg font-semibold outline-none transition focus:border-carrot disabled:opacity-60"
            aria-label="Your answer"
          />
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={busy || !value.trim()}
              className="flex-1 rounded-2xl bg-carrot px-5 py-3.5 text-lg font-extrabold text-white shadow-sm transition hover:bg-carrot-deep active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? "Checking…" : "Submit"}
            </button>
            <button
              type="button"
              onClick={skip}
              disabled={busy}
              className="rounded-2xl px-4 py-3.5 text-sm font-bold text-ink-soft underline-offset-2 transition hover:text-ink hover:underline disabled:opacity-40"
            >
              Reveal &amp; skip
            </button>
          </div>
          {attempts > 0 && !feedback && (
            <p className="text-xs text-ink-soft">Attempt {attempts + 1} — wrong answers can be retried; the clock keeps running.</p>
          )}
          {feedback && (
            <p
              className={`rounded-xl px-3 py-2 text-sm font-semibold ${
                feedback.kind === "wrong"
                  ? "bg-berry-soft text-berry"
                  : feedback.kind === "unavailable"
                    ? "bg-gold/15 text-ink"
                    : "bg-berry-soft text-berry"
              }`}
              role="status"
            >
              {feedback.kind === "wrong" ? "✗ " : "⚠ "}
              {feedback.text}
            </p>
          )}
        </form>
      )}

      {resolved && (
        <div className="animate-pop space-y-4">
          {result.status === "solved" ? (
            <div className="relative rounded-2xl bg-mint-soft px-4 py-3">
              <p className="text-lg font-extrabold text-mint">
                ✓ {result.matchedAnswer ?? "Accepted"}
                {result.carrots > 0 && <span className="ml-2 text-carrot-deep">+{result.carrots} 🥕</span>}
              </p>
              {result.judgeUsed && (
                <p className="mt-0.5 text-xs font-semibold text-ink-soft">
                  Accepted by the AI judge{result.rationale ? ` — ${result.rationale}` : ""}
                </p>
              )}
              {result.carrots > 0 && (
                <span className="carrot-float pointer-events-none absolute -top-2 right-4 text-xl font-extrabold text-carrot-deep">
                  +{result.carrots} 🥕
                </span>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-ink/5 px-4 py-3">
              <p className="text-lg font-extrabold text-ink-soft">Revealed — 0 🥕</p>
            </div>
          )}

          {result.reveal && result.reveal.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-soft">
                Valid answers · rarer = more carrots
              </p>
              <ul className="flex flex-wrap gap-2">
                {result.reveal.map((r) => (
                  <li
                    key={r.answer}
                    className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${
                      result.matchedAnswer === r.answer
                        ? "border-mint bg-mint-soft text-ink"
                        : "border-ink/10 bg-cream text-ink"
                    }`}
                  >
                    {r.answer} <span className="text-carrot-deep">{r.weight}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button
            onClick={onNext}
            className="w-full rounded-2xl bg-ink px-5 py-3.5 text-lg font-extrabold text-white transition hover:bg-ink/85 active:scale-[0.98]"
          >
            {isLast ? "See today's results →" : "Next prompt →"}
          </button>
        </div>
      )}
    </section>
  );
}
