import { describe, expect, it } from "vitest";
import {
  attemptRelease,
  automaticReleaseAt,
  canReleaseResults,
  canWithdrawResults,
  isResultReleased,
  reviewAccess,
  type ReleaseSettings,
} from "./visibility";

const endsAt = new Date("2026-12-01T10:00:00Z");
const before = new Date("2026-12-01T09:00:00Z");
const after = new Date("2026-12-01T11:00:00Z");
const released = new Date("2026-11-30T12:00:00Z");

const exam = (
  resultsVisibility: ReleaseSettings["resultsVisibility"],
  resultsPublishedAt: Date | null = null,
): ReleaseSettings => ({ resultsVisibility, endsAt, resultsPublishedAt });

describe("isResultReleased", () => {
  it("IMMEDIATE is always released", () => {
    expect(isResultReleased(exam("IMMEDIATE"), before)).toBe(true);
  });

  it("AFTER_CLOSE releases when the window ends, or earlier by hand", () => {
    expect(isResultReleased(exam("AFTER_CLOSE"), before)).toBe(false);
    expect(isResultReleased(exam("AFTER_CLOSE"), endsAt)).toBe(true);
    expect(isResultReleased(exam("AFTER_CLOSE", released), before)).toBe(true);
  });

  it("MANUAL waits for the teacher, even after the window", () => {
    expect(isResultReleased(exam("MANUAL"), after)).toBe(false);
    expect(isResultReleased(exam("MANUAL", released), before)).toBe(true);
  });
});

describe("release controls", () => {
  it("tells students when an automatic release happens", () => {
    expect(automaticReleaseAt(exam("AFTER_CLOSE"), before)).toEqual(endsAt);
    expect(automaticReleaseAt(exam("MANUAL"), before)).toBeNull();
    expect(automaticReleaseAt(exam("IMMEDIATE"), before)).toBeNull();
  });

  it("offers release only while results are hidden", () => {
    expect(canReleaseResults(exam("IMMEDIATE"), before)).toBe(false);
    expect(canReleaseResults(exam("AFTER_CLOSE"), before)).toBe(true);
    expect(canReleaseResults(exam("AFTER_CLOSE"), after)).toBe(false);
    expect(canReleaseResults(exam("MANUAL"), after)).toBe(true);
    expect(canReleaseResults(exam("MANUAL", released), after)).toBe(false);
  });

  it("offers withdraw only when it would hide results again", () => {
    expect(canWithdrawResults(exam("MANUAL", released), after)).toBe(true);
    expect(canWithdrawResults(exam("AFTER_CLOSE", released), before)).toBe(true);
    expect(canWithdrawResults(exam("AFTER_CLOSE", released), after)).toBe(false);
    expect(canWithdrawResults(exam("MANUAL"), after)).toBe(false);
  });
});

describe("reviewAccess", () => {
  it("shows nothing before release", () => {
    expect(reviewAccess({ released: false, reviewMode: "FULL" })).toEqual({
      score: false,
      responses: false,
    });
  });

  it("NONE shows the score only", () => {
    expect(reviewAccess({ released: true, reviewMode: "NONE" })).toEqual({
      score: true,
      responses: false,
    });
  });

  it.each(["RESPONSES", "FULL"] as const)("%s shows own answers and never a key", (reviewMode) => {
    expect(reviewAccess({ released: true, reviewMode })).toEqual({ score: true, responses: true });
  });
});

describe("attemptRelease", () => {
  const endsAt = new Date("2026-12-28T10:00:00Z");
  const exam = { resultsVisibility: "IMMEDIATE" as const, endsAt, resultsPublishedAt: null };
  const during = new Date("2026-12-28T09:00:00Z");
  it("holds back an exam closed for leaving until the window ends", () => {
    expect(attemptRelease(exam, "VIOLATION", during)).toEqual({
      released: false,
      availableAt: endsAt,
    });
    expect(attemptRelease(exam, "VIOLATION", endsAt).released).toBe(true);
  });
  it("follows the exam otherwise", () => {
    expect(attemptRelease(exam, "STUDENT", during).released).toBe(true);
    const manual = { ...exam, resultsVisibility: "MANUAL" as const };
    expect(attemptRelease(manual, "VIOLATION", endsAt)).toEqual({
      released: false,
      availableAt: null,
    });
  });
});
