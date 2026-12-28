import { describe, expect, it } from "vitest";
import { findBatch, meansBatch, namesABatch, sameBatchText } from "./batch-text";

const b = (name: string, code = "X") => ({ name, code });

describe("batch in the student's own words", () => {
  it.each(["52", "52nd", "52 nd batch", "Batch 52", " BATCH-52 ", "52ND BATCH"])(
    "%s means 52nd Batch",
    (text) => expect(meansBatch(text, b("52nd Batch"))).toBe(true),
  );

  it("accepts a short form and the code, not another batch", () => {
    const cse = b("CSE 13th Batch", "CSE-13");
    for (const text of ["13", "13th", "cse13", "CSE-13", "cse 13th batch"])
      expect(meansBatch(text, cse), text).toBe(true);
    for (const text of ["14", "1", "3", "EEE 13", "cse", "batch", "", "13 14"])
      expect(meansBatch(text, cse), text).toBe(false);
  });

  it("picks a batch only when exactly one fits", () => {
    const a = b("Batch 13th", "A");
    const c = b("CSE 13th-OOP", "C");
    expect(findBatch("13", [a, b("14th", "B")])).toBe(a);
    // The exact name wins over a longer one with the same number.
    expect(findBatch("13", [a, c])).toBe(a);
    expect(findBatch("13", [c, b("EEE 13", "E")])).toBeNull();
    expect(findBatch("15", [a, c])).toBeNull();
  });

  it("compares two texts and spots an empty one", () => {
    expect(sameBatchText("52nd", "batch 52")).toBe(true);
    expect(sameBatchText("batch", "batch")).toBe(false);
    expect(namesABatch("Batch")).toBe(false);
    expect(namesABatch("Evening")).toBe(true);
  });
});
