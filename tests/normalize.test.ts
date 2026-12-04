import { describe, expect, it } from "vitest";
import { compact, normalizeAnswer } from "../src/lib/normalize";

describe("normalizeAnswer", () => {
  it("lowercases, trims and collapses whitespace", () => {
    expect(normalizeAnswer("  Hypertension   ")).toBe("hypertension");
    expect(normalizeAnswer("ATRIAL   FIBRILLATION")).toBe("atrial fibrillation");
  });

  it("strips punctuation and hyphens", () => {
    expect(normalizeAnswer("Wolff-Parkinson-White!")).toBe("wolff parkinson white");
    expect(normalizeAnswer("ST-elevation (MI)")).toBe("st elevation myocardial infarction");
  });

  it("expands common abbreviations (whole string and per token)", () => {
    expect(normalizeAnswer("MI")).toBe("myocardial infarction");
    expect(normalizeAnswer("AF")).toBe("atrial fibrillation");
    expect(normalizeAnswer("HTN")).toBe("hypertension");
    expect(normalizeAnswer("ACEi")).toBe("ace inhibitor");
    expect(normalizeAnswer("inferior MI")).toBe("inferior myocardial infarction");
    expect(normalizeAnswer("EKG")).toBe("ecg");
  });

  it("removes possessives and leading articles", () => {
    expect(normalizeAnswer("Dressler's syndrome")).toBe("dressler syndrome");
    expect(normalizeAnswer("the mitral valve")).toBe("mitral valve");
    expect(normalizeAnswer("A beta blocker")).toBe("beta blocker");
  });

  it("compact() ignores whitespace", () => {
    expect(compact("beta blocker")).toBe("betablocker");
    expect(compact(normalizeAnswer("beta-blocker"))).toBe("betablocker");
  });
});
