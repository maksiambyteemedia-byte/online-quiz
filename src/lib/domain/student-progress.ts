/** What a student's dashboard says about their exams and courses. Pure. */

export type StudentExamState =
  | "IN_PROGRESS"
  | "NOT_STARTED"
  | "UPCOMING"
  | "COMPLETED"
  /** The window closed and the student never started. */
  | "MISSED";

export type ExamProgress = {
  phase: "SCHEDULED" | "OPEN" | "CLOSED" | "DRAFT" | "ARCHIVED";
  attemptsUsed: number;
  activeAttemptId: string | null;
};

/** A finished attempt completes the exam, also while others can still take it. */
export function studentExamState(exam: ExamProgress): StudentExamState {
  if (exam.activeAttemptId) return "IN_PROGRESS";
  if (exam.attemptsUsed > 0) return "COMPLETED";
  if (exam.phase === "OPEN") return "NOT_STARTED";
  return exam.phase === "SCHEDULED" ? "UPCOMING" : "MISSED";
}

/** Another attempt is possible: never after an attempt that was closed for leaving. */
export function canStartAgain(
  exam: ExamProgress & { maxAttempts: number; closedForLeaving: boolean },
): boolean {
  return (
    exam.phase === "OPEN" &&
    exam.activeAttemptId === null &&
    exam.attemptsUsed > 0 &&
    exam.attemptsUsed < exam.maxAttempts &&
    !exam.closedForLeaving
  );
}

type Course = { id: string; code: string; name: string };

export type ScoredAttempt = {
  examId: string;
  course: Course;
  /** Null while the result is hidden from the student or not fully marked. */
  percentage: number | null;
};

const round = (n: number) => Math.round(n * 10) / 10;
const mean = (values: number[]) =>
  values.length === 0 ? null : round(values.reduce((a, b) => a + b, 0) / values.length);

/**
 * Average percentage overall and per course: the best attempt of each exam counts once, and only
 * results the student may see, so a hidden score cannot be worked out from an average.
 */
export function performance(attempts: readonly ScoredAttempt[]) {
  const best = new Map<string, { course: Course; percentage: number }>();
  for (const a of attempts) {
    if (a.percentage === null) continue;
    const known = best.get(a.examId);
    if (!known || a.percentage > known.percentage) {
      best.set(a.examId, { course: a.course, percentage: a.percentage });
    }
  }
  const courses = new Map<string, { course: Course; values: number[] }>();
  for (const { course, percentage } of best.values()) {
    const row = courses.get(course.id) ?? { course, values: [] };
    row.values.push(percentage);
    courses.set(course.id, row);
  }
  return {
    average: mean([...best.values()].map((b) => b.percentage)),
    exams: best.size,
    byCourse: new Map(
      [...courses].map(([id, { course, values }]) => [
        id,
        { course, exams: values.length, average: mean(values)! },
      ]),
    ),
  };
}
