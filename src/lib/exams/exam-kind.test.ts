import { describe, expect, it } from "vitest";
import { kindAllows, offeredQuestionTypes } from "./exam-kind";

describe("kindAllows", () => {
  it("keeps written questions out of MCQ exams only", () => {
    expect(kindAllows("MCQ", "ESSAY")).toBe(false);
    expect(kindAllows("MCQ", "NUMERIC")).toBe(true);
    expect(kindAllows("WRITTEN_MCQ", "ESSAY")).toBe(true);
    expect(kindAllows(null, "ESSAY")).toBe(true);
  });
});

describe("offeredQuestionTypes", () => {
  it("offers MCQ, and written only where it is allowed", () => {
    expect(offeredQuestionTypes("MCQ")).toEqual(["SINGLE_CHOICE", "MULTIPLE_CHOICE"]);
    expect(offeredQuestionTypes("WRITTEN_MCQ")).toContain("ESSAY");
    expect(offeredQuestionTypes(null)).toContain("ESSAY");
  });

  it("keeps the type of an edited question", () => {
    expect(offeredQuestionTypes("MCQ", "NUMERIC")).toContain("NUMERIC");
    expect(offeredQuestionTypes("MCQ", "SINGLE_CHOICE")).toHaveLength(2);
  });
});
