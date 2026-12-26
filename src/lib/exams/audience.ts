/** Who is invited to an exam: the batches, and how many different students that makes in total. */
export type ExamAudience = { batches: string[]; students: number };

const plural = (n: number) => `${n} student${n === 1 ? "" : "s"}`;

/** What publishing does for the invited students, shown before the teacher confirms. */
export function audienceText({ batches, students }: ExamAudience): string {
  if (batches.length === 0 && students === 0) {
    return "Nobody is invited yet, so no student will see it until you invite a batch.";
  }
  if (batches.length === 0) return `${plural(students)} will be invited and notified.`;
  const names = batches.join(", ");
  if (students === 0) {
    return `${names} is invited, but has no approved students yet. They are notified once they join.`;
  }
  return `${names} (${plural(students)}) will be invited and notified.`;
}
