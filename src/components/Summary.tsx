"use client";

import { useMemo, useState } from "react";
import type { PublicQuestion } from "@/lib/types";
import { rankById, rankForCarrots, type Rank } from "@/lib/constants";
import {
  buildShareText,
  earnedToday,
  formatClock,
  formatCountdown,
  type DayState,
} from "@/lib/player";
import { RankLadder } from "./RankLadder";

interface Props {
  date: string;
  day: DayState;
  questions: PublicQuestion[];
  bank: number;
  streak: number;
  newBestRank: Rank | null;
  now: number;
}

const CONFETTI = ["🥕", "🎉", "✨", "🩺", "🔪"];

export function Summary({ date, day, questions, bank, streak, newBestRank, now }: Props) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const earned = earnedToday(day);
  const elapsed = (day.finishedAt ?? now) - (day.startedAt ?? day.finishedAt ?? now);
  const rank = rankById(day.claimedRankId) ?? rankForCarrots(bank);

  const nextMidnight = Date.parse(`${date}T00:00:00Z`) + 86_400_000;
  const countdown = formatCountdown(nextMidnight - now);

  const confetti = useMemo(() => {
    if (!newBestRank) return [];
    return Array.from({ length: 22 }, (_, i) => ({
      id: i,
      emoji: CONFETTI[i % CONFETTI.length],
      left: Math.random() * 100,
      delay: Math.random() * 0.9,
      duration: 2.2 + Math.random() * 1.4,
    }));
  }, [newBestRank]);

  async function share() {
    const text = buildShareText({
      date,
      earned,
      elapsedMs: elapsed,
      streak,
      rank,
      results: questions.map((q) => day.results[q.id]),
      origin: typeof window !== "undefined" ? window.location.origin : "",
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopyState("copied");
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        setCopyState("copied");
      } catch {
        setCopyState("failed");
      }
    }
    setTimeout(() => setCopyState("idle"), 2500);
  }

  return (
    <div className="animate-enter space-y-4 py-6">
      {confetti.map((c) => (
        <span
          key={c.id}
          className="confetti-piece"
          style={{ left: `${c.left}%`, animationDelay: `${c.delay}s`, animationDuration: `${c.duration}s` }}
          aria-hidden="true"
        >
          {c.emoji}
        </span>
      ))}

      <div className="rounded-3xl border border-ink/10 bg-paper p-6 text-center shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">Round complete · {date}</p>
        <p className="mt-2 text-5xl font-extrabold text-carrot-deep">🥕 {earned}</p>
        <p className="mt-1 text-sm font-semibold text-ink-soft">carrots earned today</p>
        <div className="mt-4 flex items-center justify-center gap-6 text-sm font-bold">
          <span>⏱ {formatClock(elapsed)}</span>
          <span>🔥 {streak}-day streak</span>
          <span>🏦 {bank} total</span>
        </div>
      </div>

      <div
        className={`rounded-3xl border p-6 text-center shadow-sm ${
          newBestRank ? "animate-glow border-carrot bg-carrot-soft" : "border-ink/10 bg-paper"
        }`}
      >
        {rank ? (
          <>
            <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">
              {newBestRank ? "🎉 New rank claimed!" : "Your rank"}
            </p>
            <p className="mt-2 text-6xl" aria-hidden="true">{rank.emoji}</p>
            <p className="mt-1 text-2xl font-extrabold">{rank.name}</p>
            <p className="mt-1 text-xs text-ink-soft">Claimed at {rank.threshold} cumulative carrots</p>
          </>
        ) : (
          <>
            <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">No rank yet</p>
            <p className="mt-2 text-4xl" aria-hidden="true">🥕</p>
            <p className="mt-1 text-sm font-semibold text-ink-soft">
              {30 - bank > 0 ? `${30 - bank} carrots to your first rank: 🩹 Bandage` : "Keep going!"}
            </p>
          </>
        )}
      </div>

      <RankLadder total={bank} claimedId={day.claimedRankId} />

      <div className="rounded-3xl border border-ink/10 bg-paper p-5 shadow-sm">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-ink-soft">Today's prompts</h2>
        <ul className="space-y-2">
          {questions.map((q, i) => {
            const r = day.results[q.id];
            return (
              <li key={q.id} className="flex items-center gap-3 text-sm">
                <span className="text-lg" aria-hidden="true">{r?.status === "solved" ? "🟧" : "⬜"}</span>
                <span className="flex-1 truncate font-semibold">{i + 1}. {q.prompt_text}</span>
                <span className="font-extrabold text-carrot-deep">{r?.status === "solved" ? `+${r.carrots}` : "0"}</span>
              </li>
            );
          })}
        </ul>
      </div>

      <button
        onClick={share}
        className="w-full rounded-2xl bg-carrot px-5 py-4 text-lg font-extrabold text-white shadow-sm transition hover:bg-carrot-deep active:scale-[0.98]"
      >
        {copyState === "copied" ? "Copied! Paste it anywhere ✓" : copyState === "failed" ? "Copy failed — long-press to share" : "Share today's score 📋"}
      </button>

      <p className="text-center text-sm font-semibold text-ink-soft">
        New prompts in <span className="font-extrabold text-ink">{countdown}</span> (UTC midnight)
      </p>
    </div>
  );
}
