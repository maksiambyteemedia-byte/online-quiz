import { centsToMarks, marksToCents } from "./marks";

/**
 * A course total out of 100: the average of two class tests for the course's class test share,
 * and the final exam for the rest. Pure.
 */
export const COURSE_ROLES = ["CLASS_TEST_1", "CLASS_TEST_2", "FINAL", "OTHER"] as const;
export type CourseRole = (typeof COURSE_ROLES)[number];

export const COURSE_ROLE_LABEL: Record<CourseRole, string> = {
  CLASS_TEST_1: "Class Test 1",
  CLASS_TEST_2: "Class Test 2",
  FINAL: "Final Exam",
  OTHER: "Other (not in the course total)",
};

export const TOTAL_PARTS = ["CLASS_TEST_1", "CLASS_TEST_2", "FINAL"] as const;
export type TotalPart = (typeof TOTAL_PARTS)[number];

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

export type CourseTotal = {
  parts: Record<TotalPart, PartResult>;
  /** Marks from the class tests, from the final, and together; null when nothing counts yet. */
  classTests: string | null;
  final: string | null;
  total: string | null;
  /** What `total` is out of so far; 100 once every part counts. */
  outOf: string;
  complete: boolean;
};

export function courseTotal(exams: readonly CountedExam[], classTestPercent: number): CourseTotal {
  const parts = Object.fromEntries(
    TOTAL_PARTS.map((part) => [part, partResult(exams.filter((e) => e.role === part))]),
  ) as Record<TotalPart, PartResult>;

  // Each class test is worth half the class test share, which makes the two an average.
  const worth: Record<TotalPart, number> = {
    CLASS_TEST_1: classTestPercent * 50,
    CLASS_TEST_2: classTestPercent * 50,
    FINAL: (100 - classTestPercent) * 100,
  };
  const counts = (part: TotalPart) =>
    parts[part].status === "SCORED" || parts[part].status === "MISSED";
  // Percentages and worth are both in hundredths; rounded once, after adding.
  const earned = (wanted: readonly TotalPart[]) => {
    const counted = wanted.filter(counts);
    if (counted.length === 0) return null;
    const raw = counted.reduce((sum, part) => {
      const p = parts[part];
      return sum + (p.status === "SCORED" ? marksToCents(p.percentage) * worth[part] : 0);
    }, 0);
    return Math.round(raw / 10_000);
  };
  const classTests = earned(["CLASS_TEST_1", "CLASS_TEST_2"]);
  const final = earned(["FINAL"]);
  const text = (cents: number | null) => (cents === null ? null : centsToMarks(cents));
  return {
    parts,
    classTests: text(classTests),
    final: text(final),
    // The sum of the two shown numbers, so the table always adds up.
    total:
      classTests === null && final === null ? null : centsToMarks((classTests ?? 0) + (final ?? 0)),
    outOf: centsToMarks(TOTAL_PARTS.filter(counts).reduce((sum, part) => sum + worth[part], 0)),
    complete: TOTAL_PARTS.every(counts),
  };
}

/** "15/30 so far", "57/100", or null when nothing counts yet. */
export function totalText(total: CourseTotal): string | null {
  if (total.total === null) return null;
  return `${total.total}/${total.outOf}${total.complete ? "" : " so far"}`;
}
