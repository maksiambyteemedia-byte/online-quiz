import { describe, expect, it } from "vitest";
import { courseTotal, totalText, type CountedExam, type CourseRole } from "./course-total";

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

describe("courseTotal", () => {
  it("adds the average of the class tests to the final exam", () => {
    const t = courseTotal([ct1, ct2, exam("FINAL", [mark(60, 100)])], 30);
    expect(t).toMatchObject({ classTests: "15", final: "42", total: "57", complete: true });
    expect(totalText(t)).toBe("57/100");
  });

  it("shows what counts so far", () => {
    expect(totalText(courseTotal([ct1, ct2], 30))).toBe("15/30 so far");
    expect(totalText(courseTotal([ct1], 30))).toBe("3/15 so far");
    expect(totalText(courseTotal([], 30))).toBeNull();
  });

  it("ignores other exams", () => {
    const t = courseTotal([exam("OTHER", [mark(10, 10)])], 30);
    expect(t.total).toBeNull();
    expect(t.parts.FINAL.status).toBe("NONE");
  });

  it("counts a missed exam as 0 only after it closed", () => {
    expect(totalText(courseTotal([exam("CLASS_TEST_1"), ct2], 30))).toBe("12/30 so far");
    const open = courseTotal([exam("CLASS_TEST_1", [], false), ct2], 30);
    expect(open.parts.CLASS_TEST_1.status).toBe("WAITING");
    expect(totalText(open)).toBe("12/15 so far");
  });

  it("does not count a hidden or unmarked result, nor show it as 0", () => {
    const t = courseTotal([ct1, ct2, exam("FINAL", [HIDDEN])], 30);
    expect(t.parts.FINAL.status).toBe("WAITING");
    expect(totalText(t)).toBe("15/30 so far");
  });

  it("lets a second exam repair a missed one", () => {
    const missed = exam("CLASS_TEST_1");
    const again = courseTotal([missed, exam("CLASS_TEST_1", [], false)], 30);
    expect(again.parts.CLASS_TEST_1.status).toBe("WAITING");
    const done = courseTotal([missed, exam("CLASS_TEST_1", [mark(5, 10)])], 30);
    expect(done.parts.CLASS_TEST_1).toMatchObject({ status: "SCORED", score: "5" });
  });

  it("uses the best attempt", () => {
    const t = courseTotal([exam("FINAL", [mark(9, 100), mark(80, 100), mark(10, 100)])], 30);
    expect(t.final).toBe("56");
  });

  it("follows the course's own share and always adds up", () => {
    const all = [
      exam("CLASS_TEST_1", [mark(1, 3)]),
      exam("CLASS_TEST_2", [mark(2, 3)]),
      exam("FINAL", [mark(1, 3)]),
    ];
    expect(courseTotal(all, 25)).toMatchObject({
      classTests: "12.5",
      final: "25",
      total: "37.5",
      outOf: "100",
    });
    expect(courseTotal([ct1, ct2, exam("FINAL", [mark(1, 2)])], 0).total).toBe("50");
    expect(courseTotal([ct1, ct2, exam("FINAL", [mark(1, 2)])], 100).total).toBe("50");
  });
});
