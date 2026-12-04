import { describe, expect, it } from "vitest";
import {
  applyAnswer,
  buildShareText,
  computeStreak,
  defaultPlayer,
  emptyDay,
  formatClock,
  type DayState,
} from "../src/lib/player";
import type { AnswerResponse } from "../src/lib/types";

const ids = ["q1", "q2", "q3", "q4", "q5", "q6", "q7"];
const date = "2026-12-04";
const now = Date.parse("2026-12-04T12:00:00Z");

function resp(over: Partial<AnswerResponse>): AnswerResponse {
  return {
    verdict: "match",
    carrots: 12,
    matchedAnswer: "hypertension",
    weight: 12,
    rationale: null,
    reveal: [{ answer: "hypertension", weight: 12 }],
    judgeUsed: false,
    ...over,
  };
}

function startedPlayer() {
  const p = defaultPlayer();
  p.days[date] = { ...emptyDay(), startedAt: now - 60_000 };
  return p;
}

describe("applyAnswer", () => {
  it("awards carrots and records the result", () => {
    const { state } = applyAnswer(startedPlayer(), date, ids, "q1", resp({}), now);
    expect(state.bank).toBe(12);
    expect(state.days[date].results.q1.status).toBe("solved");
    expect(state.days[date].finishedAt).toBeNull();
  });

  it("never awards the same question twice", () => {
    const first = applyAnswer(startedPlayer(), date, ids, "q1", resp({}), now).state;
    const second = applyAnswer(first, date, ids, "q1", resp({ carrots: 12 }), now);
    expect(second.state.bank).toBe(12);
  });

  it("ignores incorrect/unavailable verdicts (retry allowed)", () => {
    const p = startedPlayer();
    expect(applyAnswer(p, date, ids, "q1", resp({ verdict: "incorrect", carrots: 0 }), now).state).toBe(p);
    expect(applyAnswer(p, date, ids, "q1", resp({ verdict: "unavailable", carrots: 0 }), now).state).toBe(p);
  });

  it("finishing all 7 updates streak and claims the highest eligible rank", () => {
    let p = startedPlayer();
    // 6 answers at 12 carrots = 72, then a 30-carrot answer → 102 total → Injection (80).
    for (let i = 0; i < 6; i++) {
      p = applyAnswer(p, date, ids, ids[i], resp({ carrots: 12, weight: 12 }), now).state;
    }
    const out = applyAnswer(p, date, ids, "q7", resp({ carrots: 30, weight: 30 }), now);
    expect(out.justFinished).toBe(true);
    expect(out.state.bank).toBe(102);
    expect(out.state.streak).toBe(1);
    expect(out.state.lastCompletedDate).toBe(date);
    expect(out.state.bestRankId).toBe("injection");
    expect(out.newBestRank?.id).toBe("injection");
    expect(out.state.days[date].finishedAt).toBe(now);
    expect(out.state.days[date].claimedRankId).toBe("injection");
  });

  it("skip resolves for 0 carrots", () => {
    const { state } = applyAnswer(startedPlayer(), date, ids, "q1", resp({ verdict: "skipped", carrots: 0, matchedAnswer: null }), now);
    expect(state.days[date].results.q1.status).toBe("skipped");
    expect(state.bank).toBe(0);
  });
});

describe("computeStreak", () => {
  it("increments on consecutive days", () => {
    expect(computeStreak({ streak: 3, lastCompletedDate: "2026-12-03" }, "2026-12-04")).toBe(4);
  });
  it("resets after a gap", () => {
    expect(computeStreak({ streak: 3, lastCompletedDate: "2026-12-01" }, "2026-12-04")).toBe(1);
  });
  it("does not double-count the same day", () => {
    expect(computeStreak({ streak: 3, lastCompletedDate: "2026-12-04" }, "2026-12-04")).toBe(3);
  });
});

describe("share + clock", () => {
  it("formats elapsed time", () => {
    expect(formatClock(272_000)).toBe("4:32");
  });
  it("builds a Wordle-style share block", () => {
    const day: DayState = { ...emptyDay(), startedAt: now - 272_000, finishedAt: now };
    day.results.q1 = { status: "solved", carrots: 12, matchedAnswer: "x", rationale: null, reveal: null, judgeUsed: false };
    const text = buildShareText({
      date,
      earned: 12,
      elapsedMs: 272_000,
      streak: 2,
      rank: { id: "bandage", name: "Bandage", emoji: "🩹", threshold: 30 },
      results: ids.map((id) => day.results[id]),
      origin: "https://example.com",
    });
    expect(text).toContain("Medround 🩺 2026-12-04");
    expect(text).toContain("🥕 12 carrots · ⏱ 4:32 · 2🔥");
    expect(text).toContain("🟧⬜⬜⬜⬜");
  });
});
