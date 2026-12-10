import { describe, expect, it } from "vitest";
import { matchAnswerKey, revealKey } from "../src/lib/scoring";
import type { AnswerEntry } from "../src/lib/types";

const key: AnswerEntry[] = [
  { answer: "hypertension", aliases: ["high blood pressure", "htn"], weight: 12 },
  { answer: "hyperthyroidism", aliases: ["thyrotoxicosis", "graves disease"], weight: 30 },
  { answer: "beta blocker", aliases: ["bisoprolol", "bb"], weight: 10 },
];

describe("matchAnswerKey", () => {
  it("matches the canonical answer with the stored weight", () => {
    const m = matchAnswerKey("Hypertension", key);
    expect(m?.entry.answer).toBe("hypertension");
    expect(m?.entry.weight).toBe(12);
    expect(m?.via).toBe("exact");
  });

  it("matches aliases and abbreviations", () => {
    expect(matchAnswerKey("HTN", key)?.entry.weight).toBe(12);
    expect(matchAnswerKey("high blood pressure", key)?.entry.answer).toBe("hypertension");
    expect(matchAnswerKey("thyrotoxicosis", key)?.entry.weight).toBe(30);
    expect(matchAnswerKey("BB", key)?.entry.answer).toBe("beta blocker");
  });

  it("tolerates fuzzy spelling and missing spaces", () => {
    expect(matchAnswerKey("hypertensio", key)?.entry.answer).toBe("hypertension");
    expect(matchAnswerKey("betablocker", key)?.entry.answer).toBe("beta blocker");
    expect(matchAnswerKey("bisoprolol", key)?.entry.answer).toBe("beta blocker");
  });

  it("tolerates a little filler via containment", () => {
    expect(matchAnswerKey("i think hypertension", key)?.entry.answer).toBe("hypertension");
  });

  it("does not match wrong or unrelated answers", () => {
    expect(matchAnswerKey("diabetes", key)).toBeNull();
    expect(matchAnswerKey("hypotension", key)).toBeNull();
    expect(matchAnswerKey("", key)).toBeNull();
  });

  it("never matches a negated answer (regression: 'not hypertension')", () => {
    expect(matchAnswerKey("not hypertension", key)).toBeNull();
    expect(matchAnswerKey("no evidence of hypertension", key)).toBeNull();
    expect(matchAnswerKey("without hypertension", key)).toBeNull();
    expect(matchAnswerKey("hypertension is not likely", key)).toBeNull();
    expect(matchAnswerKey("it isn't a beta blocker", key)).toBeNull();
  });
});

describe("revealKey", () => {
  it("sorts by rarity (weight desc) and limits", () => {
    const reveal = revealKey(key, 2);
    expect(reveal).toHaveLength(2);
    expect(reveal[0].answer).toBe("hyperthyroidism");
    expect(reveal[1].answer).toBe("hypertension");
  });
});
