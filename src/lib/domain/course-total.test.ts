import { describe, expect, it } from "vitest";
import { averageText, classTestMarks, type CountedExam, type CourseRole } from "./course-total";

const mark = (score: number, maxScore: number) => ({
  result: {
    percentage: ((score / maxScore) * 100).toFixed(2),
    score: String(score),
    maxScore: String(maxScore),
  },
});
const exam = (
  role: CourseRole,
  attempts: CountedExam["attempts"] = [],
  closed = true,
): CountedExam => ({ role, closed, attempts });
const HIDDEN = { result: null };

const ct1 = exam("CLASS_TEST_1", [mark(2, 10)]);
const ct2 = exam("CLASS_TEST_2", [mark(8, 10)]);

const text = (exams: CountedExam[], share = 30) => averageText(classTestMarks(exams, share));

describe("classTestMarks", () => {
  it("averages the two class tests", () => {
    expect(classTestMarks([ct1, ct2], 30).average).toEqual({
      marks: "15",
      outOf: "30",
      percentage: "50",
    });
    expect(text([ct1, ct2])).toBe("15/30 (50%)");
  });

  it("gives no average until both class tests count", () => {
    expect(text([])).toBeNull();
    expect(text([ct1])).toBeNull();
    expect(classTestMarks([ct1], 30).parts.CLASS_TEST_1.status).toBe("SCORED");
    expect(text([ct1, exam("CLASS_TEST_2", [HIDDEN])])).toBeNull();
  });

  it("ignores final and other exams", () => {
    expect(text([ct1, exam("FINAL", [mark(9, 10)]), exam("OTHER", [mark(9, 10)])])).toBeNull();
    expect(text([ct1, ct2, exam("FINAL", [mark(9, 10)])])).toBe("15/30 (50%)");
  });

  it("counts a missed test as 0 only after it closed", () => {
    expect(text([exam("CLASS_TEST_1"), ct2])).toBe("12/30 (40%)");
    expect(text([exam("CLASS_TEST_1", [], false), ct2])).toBeNull();
  });

  it("lets a second exam repair a missed one", () => {
    const missed = exam("CLASS_TEST_1");
    expect(text([missed, exam("CLASS_TEST_1", [], false), ct2])).toBeNull();
    expect(text([missed, exam("CLASS_TEST_1", [mark(5, 10)]), ct2])).toBe("19.5/30 (65%)");
  });

  it("uses the best attempt", () => {
    const tries = exam("CLASS_TEST_1", [mark(1, 10), mark(6, 10), mark(2, 10)]);
    expect(text([tries, ct2])).toBe("21/30 (70%)");
  });

  it("follows the course's own share and rounds once", () => {
    const thirds = [exam("CLASS_TEST_1", [mark(1, 3)]), exam("CLASS_TEST_2", [mark(2, 3)])];
    expect(text(thirds, 25)).toBe("12.5/25 (50%)");
    expect(text([ct1, ct2], 100)).toBe("50/100 (50%)");
  });
});
