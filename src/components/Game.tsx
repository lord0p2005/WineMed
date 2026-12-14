"use client";

import { useCallback, useEffect, useState } from "react";
import type { AnswerResponse, Question } from "@/lib/types";
import { resolveAnswer, seedRound } from "@/lib/static-game";
import { generateQuestions } from "@/lib/gemini-client";
import { judgeWithKey } from "@/lib/judge";
import {
  clearSettings,
  defaultSettings,
  loadSettings,
  saveSettings,
  type GeminiSettings,
} from "@/lib/settings";
import {
  clearRound,
  loadRound,
  recentPrompts,
  saveRound,
  type RoundSource,
  type StoredRound,
} from "@/lib/round-store";
import { todayUTC } from "@/lib/daily";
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
import { SettingsPanel } from "./SettingsPanel";
import { Summary } from "./Summary";

export function Game() {
  const [mounted, setMounted] = useState(false);
  const [player, setPlayer] = useState<PlayerState>(defaultPlayer);
  const [settings, setSettings] = useState<GeminiSettings>(defaultSettings);
  const [round, setRound] = useState<StoredRound | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [newBestRank, setNewBestRank] = useState<Rank | null>(null);
  const [view, setView] = useState<"round" | "summary">("round");
  const [step, setStep] = useState(0);

  /** Load today's round: cached Gemini set, else generate 7, else built-in bank. */
  const loadGame = useCallback(async (force = false) => {
    setLoadError(null);
    setGenError(null);
    const cfg = loadSettings();
    setSettings(cfg);
    const date = todayUTC();

    if (!force) {
      const stored = loadRound(date);
      if (stored) {
        setRound(stored);
        return;
      }
    }

    if (cfg.apiKey.trim()) {
      setGenerating(true);
      try {
        const questions = await generateQuestions(cfg, date, { avoidPrompts: recentPrompts(date) });
        const next: StoredRound = { date, source: "gemini", questions, createdAt: Date.now() };
        saveRound(next);
        setRound(next);
        return;
      } catch (err) {
        setGenError(err instanceof Error ? err.message : "Gemini did not answer.");
      } finally {
        setGenerating(false);
      }
    }

    setRound({ date, source: "bank", questions: seedRound(date), createdAt: Date.now() });
  }, []);

  useEffect(() => {
    setPlayer(loadPlayer());
    setMounted(true);
    void loadGame();
  }, [loadGame]);

  // Resume where the player left off (or jump to the summary if done).
  useEffect(() => {
    if (!round) return;
    const saved = loadPlayer().days[round.date] ?? emptyDay();
    const firstOpen = round.questions.findIndex((q) => !saved.results[q.id]);
    setStep(firstOpen === -1 ? round.questions.length - 1 : firstOpen);
    setView(saved.finishedAt ? "summary" : "round");
  }, [round]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const commit = useCallback((next: PlayerState) => {
    savePlayer(next);
    setPlayer(next);
  }, []);

  const saveKey = useCallback((next: GeminiSettings) => {
    saveSettings(next);
    setSettings(next);
    setGenError(null);
  }, []);

  const removeKey = useCallback(() => {
    clearSettings();
    setSettings(defaultSettings());
    setGenError(null);
  }, []);

  if (!mounted || (!round && !loadError)) {
    return (
      <div className="space-y-4 py-10" aria-busy="true">
        <div className="h-10 animate-pulse rounded-2xl bg-ink/10" />
        <div className="h-48 animate-pulse rounded-3xl bg-ink/10" />
        <div className="h-32 animate-pulse rounded-3xl bg-ink/10" />
        <p className="text-center text-sm font-semibold text-ink-soft">
          {generating ? "Making 7 questions with Gemini…" : "Loading today's round…"}
        </p>
      </div>
    );
  }

  if (loadError || !round) {
    return (
      <div className="py-16 text-center">
        <p className="text-4xl" aria-hidden="true">🩺</p>
        <h1 className="mt-3 text-2xl font-extrabold">Couldn't load today's round</h1>
        <p className="mt-2 text-sm text-ink-soft">{loadError}</p>
        <button
          onClick={() => void loadGame(true)}
          className="mt-5 rounded-2xl bg-carrot px-6 py-3 font-extrabold text-white transition hover:bg-carrot-deep"
        >
          Try again
        </button>
      </div>
    );
  }

  const date = round.date;
  const questions = round.questions;
  const source: RoundSource = round.source;
  const day = player.days[date] ?? emptyDay();
  const questionIds = questions.map((q) => q.id);
  const finished = day.finishedAt !== null;
  const started = day.startedAt !== null;
  const activeIndex = Math.min(step, questions.length - 1);
  const question = questions[activeIndex];
  const isLast = activeIndex === questions.length - 1;
  const hasAnswers = Object.keys(day.results).length > 0;

  async function sendAnswer(q: Question, answer: string | null, skip = false): Promise<AnswerResponse> {
    setBusy(true);
    try {
      const cfg = settings;
      const resp = await resolveAnswer(q, answer ?? "", {
        skip,
        judge: cfg.apiKey.trim()
          ? (question, raw) => judgeWithKey({ apiKey: cfg.apiKey, model: cfg.model }, question, raw)
          : undefined,
      });
      const outcome = applyAnswer(player, date, questionIds, q.id, resp, Date.now());
      if (outcome.state !== player) commit(outcome.state);
      if (outcome.newBestRank) setNewBestRank(outcome.newBestRank);
      return resp;
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    clearRound(date);
    await loadGame(true);
  }

  /* ── Summary ───────────────────────────────────────────────────── */
  if (finished && view === "summary") {
    return (
      <Summary
        date={date}
        day={day}
        questions={questions}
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
    const topics = [...new Set(questions.map((q) => q.topic))];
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

        <RoundBanner source={source} judgeEnabled={Boolean(settings.apiKey.trim())} questions={questions.length} />

        <div className="grid grid-cols-3 gap-3">
          <Stat label="Streak" value={`🔥 ${player.streak}`} />
          <Stat label="Carrot bank" value={`🥕 ${player.bank}`} />
          <Stat label="Best rank" value={bestRank ? `${bestRank.emoji} ${bestRank.name}` : "—"} />
        </div>

        <div className="rounded-3xl border border-ink/10 bg-paper p-6 text-center shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">
            {new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}
          </p>
          <p className="mt-2 text-2xl font-extrabold">{questions.length} open-ended prompts</p>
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

        <SettingsPanel
          settings={settings}
          onSave={saveKey}
          onClear={removeKey}
          onRegenerate={() => void regenerate()}
          canRegenerate={!hasAnswers}
          generating={generating}
          source={source}
          error={genError}
        />

        <RankLadder total={player.bank} />

        <div className="rounded-3xl border border-ink/10 bg-paper p-5 text-sm shadow-sm">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-ink-soft">How to play</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-ink-soft">
            <li>Seven prompts, reset at UTC midnight.</li>
            <li>Type any valid answer — fuzzy spelling counts, abbreviations welcome.</li>
            <li>
              {settings.apiKey.trim()
                ? "Answers are checked against the key, then close spellings, then the Gemini judge."
                : "Answers are checked against the key, then close spellings."}
            </li>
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
          {questions.map((q, i) => {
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
        total={questions.length}
        question={question}
        result={day.results[question.id] ?? null}
        busy={busy}
        isLast={isLast}
        onSubmit={(answer) => sendAnswer(question, answer)}
        onSkip={() => sendAnswer(question, null, true)}
        onNext={() => {
          if (isLast) setView("summary");
          else setStep(activeIndex + 1);
        }}
      />

      <RoundBanner source={source} judgeEnabled={Boolean(settings.apiKey.trim())} questions={questions.length} />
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

function RoundBanner({
  source,
  judgeEnabled,
  questions,
}: {
  source: RoundSource;
  judgeEnabled: boolean;
  questions: number;
}) {
  return (
    <p className="rounded-xl border border-gold/30 bg-gold/10 px-3 py-2 text-center text-xs font-semibold text-ink-soft">
      {source === "gemini" ? `Gemini round · ${questions} fresh questions` : `Built-in bank · ${questions} questions`} ·{" "}
      {judgeEnabled ? "AI judge on" : "AI judge off"}
    </p>
  );
}
