import { describe, expect, it, vi } from "vitest";
import { resolveAnswer, seedRound } from "../src/lib/static-game";
import type { JudgeResult, Question } from "../src/lib/types";

const question: Question = {
  id: "t-1",
  prompt_text: "Which vitamin deficiency causes night blindness?",
  topic: "endocrinology",
  source: "manual",
  difficulty: "student",
  answer_key: [
    { answer: "vitamin a", aliases: ["retinol"], weight: 10 },
    { answer: "vitamin a deficiency", aliases: [], weight: 6 },
    { answer: "vitamin d", aliases: [], weight: 20 },
  ],
  judge_rubric: null,
  status: "live",
  evidence: null,
  critic_notes: null,
  last_used_date: null,
};

describe("resolveAnswer", () => {
  it("scores a key match with the stored weight", async () => {
    const r = await resolveAnswer(question, "Retinol");
    expect(r.verdict).toBe("match");
    expect(r.carrots).toBe(10);
    expect(r.reveal).not.toBeNull();
  });

  it("scores fuzzy spelling", async () => {
    const r = await resolveAnswer(question, "vitamen a");
    expect(r.verdict).toBe("match");
  });

  it("refuses a negated answer", async () => {
    const r = await resolveAnswer(question, "not vitamin a");
    expect(r.verdict).toBe("unavailable");
    expect(r.carrots).toBe(0);
  });

  it("returns unavailable without a judge on a miss", async () => {
    const r = await resolveAnswer(question, "zinc deficiency");
    expect(r.verdict).toBe("unavailable");
  });

  it("accepts an off-key answer when the judge says novel", async () => {
    const judge = vi.fn(
      async (): Promise<JudgeResult> => ({
        verdict: "novel",
        matched_key: null,
        weight: 42,
        rationale: "Correct but rare.",
      }),
    );
    const r = await resolveAnswer(question, "xerophthalmia from retinol lack", { judge });
    expect(judge).toHaveBeenCalledOnce();
    expect(r.verdict).toBe("novel");
    expect(r.carrots).toBe(42);
    expect(r.judgeUsed).toBe(true);
  });

  it("returns incorrect with no carrots when the judge rejects", async () => {
    const judge = async (): Promise<JudgeResult> => ({
      verdict: "incorrect",
      matched_key: null,
      weight: 0,
      rationale: "Not the cause.",
    });
    const r = await resolveAnswer(question, "zinc deficiency", { judge });
    expect(r.verdict).toBe("incorrect");
    expect(r.carrots).toBe(0);
  });

  it("never scores wrong when the judge call fails", async () => {
    const judge = async (): Promise<JudgeResult> => {
      throw new Error("network down");
    };
    const r = await resolveAnswer(question, "zinc deficiency", { judge });
    expect(r.verdict).toBe("unavailable");
    expect(r.carrots).toBe(0);
  });

  it("skips and reveals without scoring", async () => {
    const r = await resolveAnswer(question, "", { skip: true });
    expect(r.verdict).toBe("skipped");
    expect(r.carrots).toBe(0);
    expect(r.reveal?.length).toBeGreaterThan(0);
  });

  it("asks for an answer when the input is empty", async () => {
    const r = await resolveAnswer(question, "   ");
    expect(r.verdict).toBe("unavailable");
  });
});

describe("seedRound", () => {
  it("gives 7 different questions from the bank", () => {
    const round = seedRound("2026-12-14");
    expect(round).toHaveLength(7);
    expect(new Set(round.map((q) => q.id)).size).toBe(7);
    expect(round).toEqual(seedRound("2026-12-14"));
  });

  it("gives a different set on a different date", () => {
    const a = seedRound("2026-12-14").map((q) => q.id);
    const b = seedRound("2026-12-15").map((q) => q.id);
    expect(a).not.toEqual(b);
  });
});
