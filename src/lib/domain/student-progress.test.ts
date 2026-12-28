import { describe, expect, it } from "vitest";
import { canStartAgain, performance, studentExamState } from "./student-progress";

const exam = { phase: "OPEN" as const, attemptsUsed: 0, activeAttemptId: null };

describe("studentExamState", () => {
  it("follows the student, not only the exam window", () => {
    expect(studentExamState(exam)).toBe("NOT_STARTED");
    expect(studentExamState({ ...exam, attemptsUsed: 1, activeAttemptId: "a" })).toBe(
      "IN_PROGRESS",
    );
    expect(studentExamState({ ...exam, attemptsUsed: 1 })).toBe("COMPLETED");
    expect(studentExamState({ ...exam, phase: "SCHEDULED" })).toBe("UPCOMING");
    expect(studentExamState({ ...exam, phase: "CLOSED" })).toBe("MISSED");
    expect(studentExamState({ ...exam, phase: "CLOSED", attemptsUsed: 1 })).toBe("COMPLETED");
  });
});

describe("canStartAgain", () => {
  const done = { ...exam, attemptsUsed: 1, maxAttempts: 2, closedForLeaving: false };
  it("needs an open exam with attempts left that was not closed for leaving", () => {
    expect(canStartAgain(done)).toBe(true);
    expect(canStartAgain({ ...done, maxAttempts: 1 })).toBe(false);
    expect(canStartAgain({ ...done, phase: "CLOSED" })).toBe(false);
    expect(canStartAgain({ ...done, closedForLeaving: true })).toBe(false);
    expect(canStartAgain({ ...done, activeAttemptId: "a" })).toBe(false);
  });
});

describe("performance", () => {
  const oop = { id: "oop", code: "CSE-1", name: "OOP" };
  const db = { id: "db", code: "CSE-2", name: "Databases" };
  it("counts the best attempt of each exam once", () => {
    const p = performance([
      { examId: "1", course: oop, percentage: 40 },
      { examId: "1", course: oop, percentage: 80 },
      { examId: "2", course: oop, percentage: 65.55 },
      { examId: "3", course: db, percentage: 100 },
    ]);
    expect(p.byCourse.get("oop")).toEqual({ course: oop, exams: 2, average: 72.8 });
    expect(p.average).toBe(81.9);
    expect(p.exams).toBe(3);
  });
  it("leaves out hidden or unfinished results", () => {
    const p = performance([{ examId: "1", course: oop, percentage: null }]);
    expect(p.average).toBeNull();
    expect(p.byCourse.size).toBe(0);
  });
  it("keeps a real zero", () => {
    expect(performance([{ examId: "1", course: oop, percentage: 0 }]).average).toBe(0);
  });
});
