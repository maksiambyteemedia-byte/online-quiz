import type { Prisma } from "@/generated/prisma/client";
import type { RoleName } from "@/lib/rbac/permissions";

/** Exams are owned by their creator; other teachers cannot see or change them. */
export function ownedExamWhere(
  user: { id: string; role: RoleName },
  examId: string,
): Prisma.ExamWhereInput {
  return { id: examId, createdById: user.role === "TEACHER" ? user.id : "__nobody__" };
}

/**
 * Students assigned directly or through the batch they signed in with (while they are still a
 * member of it). Exams of their other batches need signing in with that batch.
 */
export function assignedToStudentWhere(
  studentId: string,
  batchId: string | null,
): Prisma.ExamWhereInput {
  return {
    assignments: {
      some: {
        OR: [
          { studentId },
          ...(batchId
            ? [
                {
                  group: {
                    id: batchId,
                    members: { some: { studentId, approvedAt: { not: null } } },
                  },
                },
              ]
            : []),
        ],
      },
    },
  };
}

/**
 * Exams a user may *read* results and analytics for: teachers their own, admins every exam
 * (read-only; admins never grade or change exams).
 */
export function readableExamWhere(
  user: { id: string; role: RoleName },
  examId: string,
): Prisma.ExamWhereInput {
  if (user.role === "ADMIN") return { id: examId };
  return ownedExamWhere(user, examId);
}
