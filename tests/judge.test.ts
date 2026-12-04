import { afterEach, describe, expect, it } from "vitest";
import { judgeEnabled, validateJudgeResponse } from "../src/lib/judge";
import type { AnswerEntry } from "../src/lib/types";

describe("judgeEnabled (Gemini)", () => {
  const saved = { gemini: process.env.GEMINI_API_KEY, google: process.env.GOOGLE_API_KEY };
  afterEach(() => {
    process.env.GEMINI_API_KEY = saved.gemini;
    process.env.GOOGLE_API_KEY = saved.google;
  });
  it("is off without a key", () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    expect(judgeEnabled()).toBe(false);
  });
  it("is on with GEMINI_API_KEY or GOOGLE_API_KEY", () => {
    process.env.GEMINI_API_KEY = "test-key";
    expect(judgeEnabled()).toBe(true);
    delete process.env.GEMINI_API_KEY;
    process.env.GOOGLE_API_KEY = "test-key";
    expect(judgeEnabled()).toBe(true);
  });
});

const key: AnswerEntry[] = [
  { answer: "hypertension", aliases: ["htn"], weight: 12 },
  { answer: "hyperthyroidism", aliases: ["thyrotoxicosis"], weight: 30 },
];

describe("validateJudgeResponse cross-field rules", () => {
  it("match must name an existing canonical key and copies the STORED weight", () => {
    // Model tries to inflate the weight — stored weight must win.
    const r = validateJudgeResponse(
      { verdict: "match", matched_key: "Hypertension", weight: 99, rationale: null },
      key,
    );
    expect(r.matched_key).toBe("hypertension");
    expect(r.weight).toBe(12);
  });

  it("match naming a non-existent key is rejected", () => {
    expect(() =>
      validateJudgeResponse({ verdict: "match", matched_key: "diabetes", weight: 20, rationale: null }, key),
    ).toThrow();
  });

  it("novel needs weight 1–100 and null matched_key", () => {
    const r = validateJudgeResponse(
      { verdict: "novel", matched_key: null, weight: 45, rationale: "Valid rare cause." },
      key,
    );
    expect(r.weight).toBe(45);
    expect(() =>
      validateJudgeResponse({ verdict: "novel", matched_key: null, weight: 0, rationale: null }, key),
    ).toThrow();
    expect(() =>
      validateJudgeResponse({ verdict: "novel", matched_key: null, weight: 101, rationale: null }, key),
    ).toThrow();
  });

  it("incorrect must have weight 0", () => {
    const r = validateJudgeResponse(
      { verdict: "incorrect", matched_key: null, weight: 0, rationale: "Too vague." },
      key,
    );
    expect(r.weight).toBe(0);
    expect(() =>
      validateJudgeResponse({ verdict: "incorrect", matched_key: null, weight: 10, rationale: null }, key),
    ).toThrow();
  });

  it("rejects malformed responses", () => {
    expect(() => validateJudgeResponse(null, key)).toThrow();
    expect(() => validateJudgeResponse({ verdict: "maybe", matched_key: null, weight: 0, rationale: null }, key)).toThrow();
    expect(() => validateJudgeResponse({ verdict: "novel", matched_key: null, weight: 1.5, rationale: null }, key)).toThrow();
    expect(() => validateJudgeResponse({ verdict: "novel", matched_key: null, weight: 5, rationale: 42 }, key)).toThrow();
  });
});
