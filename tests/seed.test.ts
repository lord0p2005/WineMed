import { describe, expect, it } from "vitest";
import { seedQuestions } from "../src/lib/questions";
import { validateQuestionBank } from "../src/lib/validate";
import raw from "../data/questions.cardiology.json";

describe("cardiology seed bank (build step 1)", () => {
  it("contains exactly 50 validated questions", () => {
    const bank = validateQuestionBank(raw as unknown);
    expect(bank).toHaveLength(50);
  });

  it("is all cardiology, all unreviewed drafts", () => {
    for (const q of seedQuestions()) {
      expect(q.topic).toBe("cardiology");
      expect(q.status).toBe("draft");
      expect(q.source).toBe("manual");
    }
  });

  it("has unique ids and ≥3 answers per question with weights 1–100", () => {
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
    expect(student).toBeGreaterThanOrEqual(15);
    expect(foundation).toBeGreaterThanOrEqual(15);
  });

  it("every question carries a judge rubric", () => {
    for (const q of seedQuestions()) {
      expect(typeof q.judge_rubric).toBe("string");
      expect((q.judge_rubric ?? "").length).toBeGreaterThan(10);
    }
  });
});
