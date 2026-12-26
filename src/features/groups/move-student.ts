import type { PrismaClient } from "@/generated/prisma/client";

export type MoveOutcome =
  | { status: "OK"; studentName: string; targetName: string }
  | { status: "NOT_MEMBER" | "NO_TARGET" | "SAME" | "IN_EXAM" };

/**
 * Moves a student from one batch to another in one step, approved at once (only admins move).
 * Attempts and results belong to the student, not the batch, so nothing is lost. Not possible
 * while the student is taking an exam of the old batch: leaving would hide that exam from them.
 */
export async function moveStudent(
  db: PrismaClient,
  input: { studentId: string; fromGroupId: string; toGroupId: string; now: Date },
): Promise<MoveOutcome> {
  const { studentId, fromGroupId, toGroupId, now } = input;
  if (fromGroupId === toGroupId) return { status: "SAME" };
  return db.$transaction(async (tx) => {
    const target = await tx.group.findUnique({ where: { id: toGroupId }, select: { name: true } });
    if (!target) return { status: "NO_TARGET" as const };
    const member = await tx.groupMember.findUnique({
      where: { groupId_studentId: { groupId: fromGroupId, studentId } },
      select: { student: { select: { name: true } } },
    });
    if (!member) return { status: "NOT_MEMBER" as const };
    const running = await tx.attempt.findFirst({
      where: {
        studentId,
        status: "IN_PROGRESS",
        deadlineAt: { gt: now },
        exam: { assignments: { some: { groupId: fromGroupId } } },
      },
      select: { id: true },
    });
    if (running) return { status: "IN_EXAM" as const };

    // The count decides if two admins move the same student at the same moment.
    const { count } = await tx.groupMember.deleteMany({
      where: { groupId: fromGroupId, studentId },
    });
    if (count === 0) return { status: "NOT_MEMBER" as const };
    const added = await tx.groupMember.createMany({
      data: [{ groupId: toGroupId, studentId, approvedAt: now }],
      skipDuplicates: true,
    });
    if (added.count === 0) {
      await tx.groupMember.updateMany({
        where: { groupId: toGroupId, studentId, approvedAt: null },
        data: { approvedAt: now },
      });
    }
    return {
      status: "OK" as const,
      studentName: member.student.name,
      targetName: target.name,
    };
  });
}
