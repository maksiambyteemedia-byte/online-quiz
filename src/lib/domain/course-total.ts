import { centsToMarks, marksToCents } from "./marks";

/**
 * The average of a course's two class tests, which the university adds to its own final result.
 * FINAL is no longer offered or counted; exams saved with it keep it. Pure.
 */
export const COURSE_ROLES = ["CLASS_TEST_1", "CLASS_TEST_2", "FINAL", "OTHER"] as const;
export type CourseRole = (typeof COURSE_ROLES)[number];

export const COURSE_ROLE_LABEL: Record<CourseRole, string> = {
  CLASS_TEST_1: "Class Test 1",
  CLASS_TEST_2: "Class Test 2",
  FINAL: "Final Exam (not counted)",
  OTHER: "Other (not a class test)",
};

export const CLASS_TESTS = ["CLASS_TEST_1", "CLASS_TEST_2"] as const;
export type ClassTest = (typeof CLASS_TESTS)[number];

export type AttemptMark = {
  /** Null while the result is hidden from the student or not fully marked. */
  result: { percentage: string; score: string; maxScore: string } | null;
};

/** One exam as it applies to one student who is invited to it. */
export type CountedExam = { role: CourseRole; closed: boolean; attempts: readonly AttemptMark[] };

export type PartResult =
  | { status: "SCORED"; percentage: string; score: string; maxScore: string }
  /** The window closed without an attempt: counts as 0. */
  | { status: "MISSED" }
  /** Still to be taken, marked or released: not counted yet. */
  | { status: "WAITING" }
  | { status: "NONE" };

/**
 * The best visible result counts, so a second exam for the same part repairs a missed one. While
 * anything can still bring a result, a missed exam is not a 0 yet.
 */
function partResult(exams: readonly CountedExam[]): PartResult {
  if (exams.length === 0) return { status: "NONE" };
  let best: AttemptMark["result"] = null;
  for (const { result } of exams.flatMap((e) => e.attempts)) {
    if (result && (!best || marksToCents(result.percentage) > marksToCents(best.percentage)))
      best = result;
  }
  if (best) return { status: "SCORED", ...best };
  return exams.every((e) => e.closed && e.attempts.length === 0)
    ? { status: "MISSED" }
    : { status: "WAITING" };
}

export type ClassTestMarks = {
  parts: Record<ClassTest, PartResult>;
  /** Only once both class tests count: marks out of the course's share, and as a percentage. */
  average: { marks: string; outOf: string; percentage: string } | null;
};

export function classTestMarks(
  exams: readonly CountedExam[],
  classTestPercent: number,
): ClassTestMarks {
  const parts = Object.fromEntries(
    CLASS_TESTS.map((part) => [part, partResult(exams.filter((e) => e.role === part))]),
  ) as Record<ClassTest, PartResult>;
  let sum = 0;
  for (const part of CLASS_TESTS) {
    const p = parts[part];
    if (p.status === "SCORED") sum += marksToCents(p.percentage);
    else if (p.status !== "MISSED") return { parts, average: null };
  }
  return {
    parts,
    average: {
      // Each rounded once, from the exact sum of the two percentages.
      marks: centsToMarks(Math.round((sum * classTestPercent) / 200)),
      outOf: String(classTestPercent),
      percentage: centsToMarks(Math.round(sum / 2)),
    },
  };
}

/** "15/30 (50%)", or null until both class tests count. */
export function averageText({ average }: ClassTestMarks): string | null {
  return average && `${average.marks}/${average.outOf} (${average.percentage}%)`;
}
