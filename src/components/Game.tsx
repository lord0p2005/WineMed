"use client";

import { useCallback, useEffect, useState } from "react";
import type { AnswerResponse, DailyResponse } from "@/lib/types";
import { rankById, type Rank } from "@/lib/constants";
import {
  applyAnswer,
  defaultPlayer,
  emptyDay,
  formatClock,
  loadPlayer,
  savePlayer,
  type PlayerState,
} from "@/lib/player";
import { QuestionCard } from "./QuestionCard";
import { RankLadder, RankStrip } from "./RankLadder";
import { Summary } from "./Summary";

export function Game() {
  const [mounted, setMounted] = useState(false);
  const [player, setPlayer] = useState<PlayerState>(defaultPlayer);
  const [daily, setDaily] = useState<DailyResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [newBestRank, setNewBestRank] = useState<Rank | null>(null);
  const [view, setView] = useState<"round" | "summary">("round");
  const [step, setStep] = useState(0);

  const fetchDaily = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch("/api/daily", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load today's round");
      const d = data as DailyResponse;
      setDaily(d);
      // Resume where the player left off (or jump to the summary if done).
      const saved = loadPlayer().days[d.date] ?? emptyDay();
      const firstOpen = d.questions.findIndex((q) => !saved.results[q.id]);
      setStep(firstOpen === -1 ? d.questions.length - 1 : firstOpen);
      if (saved.finishedAt) setView("summary");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load today's round");
    }
  }, []);

  useEffect(() => {
    setPlayer(loadPlayer());
    setMounted(true);
    void fetchDaily();
  }, [fetchDaily]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const commit = useCallback((next: PlayerState) => {
    savePlayer(next);
    setPlayer(next);
  }, []);

  if (!mounted || (!daily && !loadError)) {
    return (
      <div className="space-y-4 py-10" aria-busy="true">
        <div className="h-10 animate-pulse rounded-2xl bg-ink/10" />
        <div className="h-48 animate-pulse rounded-3xl bg-ink/10" />
        <div className="h-32 animate-pulse rounded-3xl bg-ink/10" />
      </div>
    );
  }

  if (loadError || !daily) {
    return (
      <div className="py-16 text-center">
        <p className="text-4xl" aria-hidden="true">🩺</p>
        <h1 className="mt-3 text-2xl font-extrabold">Couldn't load today's round</h1>
        <p className="mt-2 text-sm text-ink-soft">{loadError}</p>
        <button
          onClick={() => void fetchDaily()}
          className="mt-5 rounded-2xl bg-carrot px-6 py-3 font-extrabold text-white transition hover:bg-carrot-deep"
        >
          Try again
        </button>
      </div>
    );
  }

  const date = daily.date;
  const day = player.days[date] ?? emptyDay();
  const questionIds = daily.questions.map((q) => q.id);
  const finished = day.finishedAt !== null;
  const started = day.startedAt !== null;
  const activeIndex = Math.min(step, daily.questions.length - 1);
  const question = daily.questions[activeIndex];
  const isLast = activeIndex === daily.questions.length - 1;

  async function sendAnswer(questionId: string, answer: string | null, skip = false): Promise<AnswerResponse> {
    setBusy(true);
    try {
      const res = await fetch("/api/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(skip ? { questionId, skip: true } : { questionId, answer }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Answer failed");
      const resp = data as AnswerResponse;
      const outcome = applyAnswer(player, date, questionIds, questionId, resp, Date.now());
      if (outcome.state !== player) commit(outcome.state);
      if (outcome.newBestRank) setNewBestRank(outcome.newBestRank);
      return resp;
    } finally {
      setBusy(false);
    }
  }

  /* ── Summary ───────────────────────────────────────────────────── */
  if (finished && view === "summary") {
    return (
      <Summary
        date={date}
        day={day}
        questions={daily.questions}
        bank={player.bank}
        streak={player.streak}
        newBestRank={newBestRank}
        now={now}
      />
    );
  }

  /* ── Intro ─────────────────────────────────────────────────────── */
  if (!started) {
    const bestRank = rankById(player.bestRankId);
    const topics = [...new Set(daily.questions.map((q) => q.topic))];
    return (
      <div className="animate-enter space-y-4 py-6">
        <header className="text-center">
          <h1 className="text-4xl font-extrabold tracking-tight">
            <span aria-hidden="true">🥕</span> Medround
          </h1>
          <p className="mt-1 text-sm font-semibold text-ink-soft">
            Daily medical trivia for med students
          </p>
        </header>

        <DemoBanner mode={daily.mode} judgeEnabled={daily.judgeEnabled} bank={daily.bank} />

        <div className="grid grid-cols-3 gap-3">
          <Stat label="Streak" value={`🔥 ${player.streak}`} />
          <Stat label="Carrot bank" value={`🥕 ${player.bank}`} />
          <Stat label="Best rank" value={bestRank ? `${bestRank.emoji} ${bestRank.name}` : "—"} />
        </div>

        <div className="rounded-3xl border border-ink/10 bg-paper p-6 text-center shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">
            {new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}
          </p>
          <p className="mt-2 text-2xl font-extrabold">7 open-ended prompts</p>
          <p className="mt-1 text-sm font-semibold capitalize text-ink-soft">{topics.join(" · ")}</p>
          <button
            onClick={() => commit({ ...player, days: { ...player.days, [date]: { ...emptyDay(), startedAt: Date.now() } } })}
            className="mt-5 w-full rounded-2xl bg-carrot px-6 py-4 text-xl font-extrabold text-white shadow-sm transition hover:bg-carrot-deep active:scale-[0.98]"
          >
            Start today's round →
          </button>
          <p className="mt-3 text-xs text-ink-soft">
            Any valid answer scores. Rarer answers earn more carrots. Wrong answers can be retried — the clock keeps running.
          </p>
        </div>

        <RankLadder total={player.bank} />

        <div className="rounded-3xl border border-ink/10 bg-paper p-5 text-sm shadow-sm">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-ink-soft">How to play</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-ink-soft">
            <li>Seven prompts, shared by everyone, reset at UTC midnight.</li>
            <li>Type any valid answer — fuzzy spelling counts, abbreviations welcome.</li>
            <li>Off-key answers are checked by an AI judge (when enabled) and cached, so scoring stays consistent.</li>
            <li>Carrots climb the ladder: 🩹 → 💉 → 🩺 → 🔪 → 🧑‍⚕️. You claim the highest rank you reach.</li>
            <li>No account needed — progress lives in this browser.</li>
          </ul>
        </div>
      </div>
    );
  }

  /* ── Playing ───────────────────────────────────────────────────── */
  const elapsed = now - (day.startedAt ?? now);

  return (
    <div className="space-y-4 py-4">
      <header className="sticky top-0 z-10 -mx-4 flex items-center justify-between border-b border-ink/5 bg-cream/95 px-4 py-3 backdrop-blur">
        <span className="text-lg font-extrabold">
          <span aria-hidden="true">🥕</span> Medround
        </span>
        <div className="flex items-center gap-4 text-sm font-extrabold">
          <span title="Elapsed time">⏱ {formatClock(elapsed)}</span>
          <span title="Carrot bank" className="text-carrot-deep">🥕 {player.bank}</span>
          <span title="Streak">🔥 {player.streak}</span>
        </div>
      </header>

      <div className="flex items-center justify-between gap-3">
        <ol className="flex gap-1.5" aria-label="Round progress">
          {daily.questions.map((q, i) => {
            const r = day.results[q.id];
            const cls = r
              ? r.status === "solved"
                ? "bg-mint"
                : "bg-ink/25"
              : i === activeIndex
                ? "bg-carrot animate-pulse"
                : "bg-ink/10";
            return <li key={q.id} className={`h-2.5 w-2.5 rounded-full ${cls}`} />;
          })}
        </ol>
        <RankStrip total={player.bank} />
      </div>

      <QuestionCard
        key={question.id}
        index={activeIndex}
        total={daily.questions.length}
        question={question}
        result={day.results[question.id] ?? null}
        busy={busy}
        isLast={isLast}
        onSubmit={(answer) => sendAnswer(question.id, answer)}
        onSkip={() => sendAnswer(question.id, null, true)}
        onNext={() => {
          if (isLast) setView("summary");
          else setStep(activeIndex + 1);
        }}
      />

      <DemoBanner mode={daily.mode} judgeEnabled={daily.judgeEnabled} bank={daily.bank} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-ink/10 bg-paper px-3 py-3 text-center shadow-sm">
      <p className="text-[10px] font-bold uppercase tracking-wide text-ink-soft">{label}</p>
      <p className="mt-0.5 truncate text-sm font-extrabold">{value}</p>
    </div>
  );
}

function DemoBanner({ mode, judgeEnabled, bank }: { mode: "demo" | "live"; judgeEnabled: boolean; bank: { questions: number; topics: number } }) {
  if (mode === "live") return null;
  return (
    <p className="rounded-xl border border-gold/30 bg-gold/10 px-3 py-2 text-center text-xs font-semibold text-ink-soft">
      Private demo · {bank.questions} draft questions across {bank.topics} topics pending human review · AI judge {judgeEnabled ? "on" : "offline"}
    </p>
  );
}
