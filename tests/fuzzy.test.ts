import { describe, expect, it } from "vitest";
import { fuzzyMatch, levenshtein, maxDistance } from "../src/lib/fuzzy";

describe("levenshtein", () => {
  it("computes edit distance", () => {
    expect(levenshtein("statin", "statins")).toBe(1);
    expect(levenshtein("digoxin", "digoxn")).toBe(1);
    expect(levenshtein("kitten", "sitting")).toBe(3);
    expect(levenshtein("abc", "abc")).toBe(0);
  });

  it("early-exits beyond the cap", () => {
    expect(levenshtein("abcdef", "uvwxyz", 2)).toBeGreaterThan(2);
  });
});

describe("maxDistance", () => {
  it("scales tolerance with length", () => {
    expect(maxDistance(4)).toBe(0);
    expect(maxDistance(6)).toBe(1);
    expect(maxDistance(12)).toBe(2);
  });
});

describe("fuzzyMatch", () => {
  const candidates = ["hypertension", "statin", "digoxin", "af"];

  it("accepts close-enough spellings", () => {
    expect(fuzzyMatch("hypertensio", candidates)?.candidate).toBe("hypertension");
    expect(fuzzyMatch("statins", candidates)?.candidate).toBe("statin");
    expect(fuzzyMatch("digoxn", candidates)?.candidate).toBe("digoxin");
  });

  it("keeps short answers strict", () => {
    expect(fuzzyMatch("af", candidates)?.candidate).toBe("af");
    expect(fuzzyMatch("afl", candidates)).toBeNull();
  });

  it("rejects genuinely different answers", () => {
    expect(fuzzyMatch("diabetes", candidates)).toBeNull();
  });

  it("never fuzzy-matches clinically opposite hypo-/hyper- terms", () => {
    // These pairs are within edit-distance budget but must stay distinct.
    expect(fuzzyMatch("hypotension", ["hypertension"])).toBeNull();
    expect(fuzzyMatch("hypokalemia", ["hyperkalemia"])).toBeNull();
    expect(fuzzyMatch("hypothyroidism", ["hyperthyroidism"])).toBeNull();
    expect(fuzzyMatch("hyperkalemia", ["hypokalemia"])).toBeNull();
  });
});
