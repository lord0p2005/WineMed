"use client";

import { RANKS, nextRank, rankForCarrots } from "@/lib/constants";

/** Full ladder with progress — used on intro and summary screens. */
export function RankLadder({ total, claimedId }: { total: number; claimedId?: string | null }) {
  const current = rankForCarrots(total);
  const next = nextRank(total);
  const top = RANKS[RANKS.length - 1].threshold;
  const pct = Math.min(100, Math.round((total / top) * 100));

  return (
    <div className="rounded-3xl border border-ink/10 bg-paper p-5 shadow-sm">
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="text-sm font-bold uppercase tracking-wide text-ink-soft">Progression ladder</h2>
        <span className="text-sm font-bold text-carrot-deep">🥕 {total}</span>
      </div>

      <div className="relative mb-5 h-2.5 overflow-hidden rounded-full bg-ink/10">
        <div
          className="h-full rounded-full bg-gradient-to-r from-carrot to-carrot-deep transition-all duration-700"
          style={{ width: `${pct}%` }}
        />
      </div>

      <ol className="flex items-start justify-between gap-1">
        {RANKS.map((rank) => {
          const reached = total >= rank.threshold;
          const isCurrent = current?.id === rank.id;
          const isClaimed = claimedId === rank.id;
          return (
            <li key={rank.id} className="flex w-1/5 flex-col items-center text-center">
              <span
                className={[
                  "flex h-11 w-11 items-center justify-center rounded-2xl text-2xl transition",
                  reached ? "bg-carrot-soft" : "bg-ink/5 grayscale opacity-50",
                  isCurrent ? "ring-2 ring-carrot ring-offset-2 ring-offset-paper" : "",
                  isClaimed ? "animate-glow" : "",
                ].join(" ")}
                aria-hidden="true"
              >
                {rank.emoji}
              </span>
              <span className={`mt-1.5 text-[11px] font-bold leading-tight ${reached ? "text-ink" : "text-ink-soft"}`}>
                {rank.name}
              </span>
              <span className="text-[10px] text-ink-soft">{rank.threshold} 🥕</span>
            </li>
          );
        })}
      </ol>

      <p className="mt-4 text-center text-xs text-ink-soft">
        {next
          ? `${next.threshold - total} carrots to ${next.emoji} ${next.name}`
          : "Top of the ladder — you're a Surgeon. 🎉"}
      </p>
    </div>
  );
}

/** Compact strip for the in-game header. */
export function RankStrip({ total }: { total: number }) {
  const current = rankForCarrots(total);
  const next = nextRank(total);
  return (
    <div className="flex items-center gap-1.5 text-lg" title={current ? `Rank: ${current.name}` : "No rank yet"}>
      {RANKS.map((rank) => (
        <span
          key={rank.id}
          className={total >= rank.threshold ? "" : "opacity-25 grayscale"}
          aria-hidden="true"
        >
          {rank.emoji}
        </span>
      ))}
      {next && (
        <span className="ml-1 text-[11px] font-semibold text-ink-soft">
          {next.threshold - total} to {next.name}
        </span>
      )}
    </div>
  );
}
