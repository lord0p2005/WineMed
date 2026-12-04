import { describe, expect, it } from "vitest";
import { bankStats, seedQuestions } from "../src/lib/questions";
import { validateQuestionBank } from "../src/lib/validate";

describe("question database (repo = DB)", () => {
  it("loads 100 validated questions across multiple topic files", () => {
    const bank = seedQuestions();
    expect(bank.length).toBe(100);
    expect(() => validateQuestionBank(bank as unknown)).not.toThrow();
    const stats = bankStats();
    expect(stats.questions).toBe(100);
    expect(stats.topics).toBeGreaterThanOrEqual(6);
  });

  it("covers cardiology plus at least five other topics", () => {
    const topics = new Set(seedQuestions().map((q) => q.topic));
    expect(topics.has("cardiology")).toBe(true);
    for (const t of ["pharmacology", "respiratory", "gastroenterology", "neurology", "endocrinology"]) {
      expect(topics.has(t)).toBe(true);
    }
  });

  it("is all unreviewed drafts from manual curation", () => {
    for (const q of seedQuestions()) {
      expect(q.status).toBe("draft");
      expect(q.source).toBe("manual");
    }
  });

  it("has unique ids across ALL files and ≥3 answers with weights 1–100", () => {
    const ids = new Set<string>();
    for (const q of seedQuestions()) {
      expect(ids.has(q.id)).toBe(false);
      ids.add(q.id);
      expect(q.answer_key.length).toBeGreaterThanOrEqual(3);
      for (const e of q.answer_key) {
        expect(Number.isInteger(e.weight)).toBe(true);
        expect(e.weight).toBeGreaterThanOrEqual(1);
        expect(e.weight).toBeLessThanOrEqual(100);
      }
    }
  });

  it("mixes student and foundation difficulty", () => {
    const bank = seedQuestions();
    const student = bank.filter((q) => q.difficulty === "student").length;
    const foundation = bank.filter((q) => q.difficulty === "foundation").length;
    expect(student).toBeGreaterThanOrEqual(30);
    expect(foundation).toBeGreaterThanOrEqual(20);
  });

  it("every question carries a judge rubric", () => {
    for (const q of seedQuestions()) {
      expect(typeof q.judge_rubric).toBe("string");
      expect((q.judge_rubric ?? "").length).toBeGreaterThan(10);
    }
  });
});
