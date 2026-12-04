import { describe, expect, it } from "vitest";
import { hash32, selectDailyQuestions, todayUTC } from "../src/lib/daily";
import { seedQuestions } from "../src/lib/questions";
import type { Question } from "../src/lib/types";

const bank = seedQuestions();

describe("selectDailyQuestions", () => {
  it("returns 7 unique questions", () => {
    const ids = selectDailyQuestions("2026-12-04", bank);
    expect(ids).toHaveLength(7);
    expect(new Set(ids).size).toBe(7);
    for (const id of ids) expect(bank.some((q) => q.id === id)).toBe(true);
  });

  it("is deterministic for the same date (restart-proof in demo mode)", () => {
    const a = selectDailyQuestions("2026-12-04", bank);
    const b = selectDailyQuestions("2026-12-04", [...bank].reverse());
    expect(a).toEqual(b);
  });

  it("varies across dates", () => {
    const a = selectDailyQuestions("2026-12-04", bank);
    const b = selectDailyQuestions("2026-12-05", bank);
    expect(a).not.toEqual(b);
  });

  it("mixes difficulty (≥2 student and ≥2 foundation with the seed bank)", () => {
    const ids = selectDailyQuestions("2026-12-04", bank);
    const diffs = ids.map((id) => bank.find((q) => q.id === id)!.difficulty);
    expect(diffs.filter((d) => d === "student").length).toBeGreaterThanOrEqual(2);
    expect(diffs.filter((d) => d === "foundation").length).toBeGreaterThanOrEqual(2);
  });

  it("mixes topics across the multi-topic bank (≥4 distinct topics)", () => {
    const ids = selectDailyQuestions("2026-12-04", bank);
    const topics = new Set(ids.map((id) => bank.find((q) => q.id === id)!.topic));
    expect(topics.size).toBeGreaterThanOrEqual(4);
  });

  it("fails visibly instead of publishing a partial set", () => {
    expect(() => selectDailyQuestions("2026-12-04", bank.slice(0, 5))).toThrow();
  });

  it("deprioritizes recently used questions in live mode when alternatives exist", () => {
    const recent: Question[] = bank.map((q, i) =>
      i < 20 ? { ...q, last_used_date: "2026-12-01" } : { ...q, last_used_date: null },
    );
    const ids = selectDailyQuestions("2026-12-04", recent, { excludeRecentDays: 14 });
    for (const id of ids) {
      expect(recent.find((q) => q.id === id)!.last_used_date).toBeNull();
    }
  });

  it("still fills 7 when everything was used recently", () => {
    const allRecent: Question[] = bank.map((q) => ({ ...q, last_used_date: "2026-12-03" }));
    expect(selectDailyQuestions("2026-12-04", allRecent, { excludeRecentDays: 14 })).toHaveLength(7);
  });
});

describe("date helpers", () => {
  it("todayUTC formats YYYY-MM-DD", () => {
    expect(todayUTC(new Date("2026-12-04T23:59:59Z"))).toBe("2026-12-04");
  });
  it("hash32 is stable and unsigned", () => {
    expect(hash32("2026-12-04:cardio-001")).toBe(hash32("2026-12-04:cardio-001"));
    expect(hash32("x")).toBeGreaterThanOrEqual(0);
  });
});
