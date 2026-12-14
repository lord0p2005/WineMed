import { describe, expect, it } from "vitest";
import { buildGenerationPrompt, parseGeneratedQuestions } from "../src/lib/gemini-client";

const DATE = "2026-12-14";

function rawQuestion(overrides: Record<string, unknown> = {}) {
  return {
    prompt_text: "Which valve is most often affected in rheumatic heart disease?",
    topic: "cardiology",
    difficulty: "student",
    judge_rubric: "The mitral valve is required.",
    answer_key: [
      { answer: "mitral valve", aliases: ["bicuspid valve"], weight: 12 },
      { answer: "aortic valve", aliases: [], weight: 25 },
      { answer: "tricuspid valve", aliases: [], weight: 40 },
    ],
    ...overrides,
  };
}

function payload(count = 7) {
  return {
    questions: Array.from({ length: count }, (_, i) =>
      rawQuestion({ prompt_text: `Question number ${i + 1} about a clinical sign?` }),
    ),
  };
}

describe("parseGeneratedQuestions", () => {
  it("turns 7 raw questions into bank-format questions", () => {
    const qs = parseGeneratedQuestions(payload(), DATE);
    expect(qs).toHaveLength(7);
    expect(qs[0].id).toBe(`g-${DATE}-1`);
    expect(qs[0].source).toBe("llm");
    expect(qs[0].status).toBe("live");
    expect(qs[0].last_used_date).toBe(DATE);
    // Sorted by weight (rarest first), so the reveal shows rare answers first.
    expect(qs[0].answer_key.map((e) => e.answer)).toEqual(["tricuspid valve", "aortic valve", "mitral valve"]);
  });

  it("rejects a set that is not exactly 7", () => {
    expect(() => parseGeneratedQuestions(payload(6), DATE)).toThrow(/6 questions/);
    expect(() => parseGeneratedQuestions(payload(8), DATE)).toThrow();
  });

  it("rejects a repeated prompt", () => {
    const data = payload();
    data.questions[1].prompt_text = data.questions[0].prompt_text;
    expect(() => parseGeneratedQuestions(data, DATE)).toThrow(/repeats/);
  });

  it("rejects an answer key with fewer than 3 usable entries", () => {
    const data = payload();
    data.questions[2].answer_key = [
      { answer: "mitral valve", aliases: [], weight: 10 },
      { answer: "aortic valve", aliases: [], weight: 20 },
    ];
    expect(() => parseGeneratedQuestions(data, DATE)).toThrow(/at least 3 answers/);
  });

  it("drops bad entries, clamps weights and removes duplicates", () => {
    const data = payload();
    // Model output is untrusted: wrong types must be dropped, not crash the round.
    data.questions[0].answer_key = [
      { answer: "mitral valve", aliases: ["mitral valve", "bicuspid valve"], weight: 250 },
      { answer: "aortic valve", aliases: [], weight: 0 },
      { answer: "tricuspid valve", aliases: [], weight: "high" },
      { answer: "pulmonary valve", aliases: [], weight: 33.7 },
      { answer: "pulmonic valve", aliases: [], weight: 5 },
    ] as unknown as typeof data.questions[0]["answer_key"];
    const qs = parseGeneratedQuestions(data, DATE);
    expect(qs[0].answer_key).toEqual([
      { answer: "mitral valve", aliases: ["bicuspid valve"], weight: 100 },
      { answer: "pulmonary valve", aliases: [], weight: 34 },
      { answer: "pulmonic valve", aliases: [], weight: 5 },
    ]);
  });

  it("defaults an unknown difficulty to student and a missing topic to general", () => {
    const data = payload();
    data.questions[3].difficulty = "expert";
    data.questions[3].topic = "";
    const qs = parseGeneratedQuestions(data, DATE);
    expect(qs[3].difficulty).toBe("student");
    expect(qs[3].topic).toBe("general");
  });

  it("rejects a missing questions array", () => {
    expect(() => parseGeneratedQuestions({}, DATE)).toThrow();
    expect(() => parseGeneratedQuestions(null, DATE)).toThrow();
  });
});

describe("buildGenerationPrompt", () => {
  it("lists recent prompts to avoid", () => {
    const prompt = buildGenerationPrompt(DATE, ["Prompt A?", "Prompt B?"]);
    expect(prompt).toContain(DATE);
    expect(prompt).toContain("Prompt A?");
    expect(prompt).toContain("7");
  });

  it("works without recent prompts", () => {
    expect(buildGenerationPrompt(DATE)).toContain("no recent prompts");
  });
});
