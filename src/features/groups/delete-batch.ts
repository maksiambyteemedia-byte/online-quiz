import type { PrismaClient } from "@/generated/prisma/client";

export type DeleteBatchOutcome =
  | { status: "OK"; code: string; name: string; students: number; targetName: string | null }
  | { status: "NOT_FOUND" }
  | { status: "NO_TARGET" };

/**
 * Deletes a batch without taking anything from its students. Every exam the batch was invited to is
 * first assigned to its approved students one by one, so they keep their exams (also a running one)
 * and results, and teachers keep their student lists. With a target the members move there;
 * otherwise they are in no batch and ask for one when they next sign in.
 */
export async function deleteBatch(
  db: PrismaClient,
  input: { groupId: string; targetId: string | null },
): Promise<DeleteBatchOutcome> {
  const { groupId, targetId } = input;
  if (targetId === groupId) return { status: "NO_TARGET" };
  return db.$transaction(
    async (tx) => {
      // Locked, so nobody joins or is invited between copying and deleting.
      await tx.$queryRaw`SELECT "id" FROM "Group" WHERE "id" = ${groupId} FOR UPDATE`;
      const group = await tx.group.findUnique({
        where: { id: groupId },
        select: {
          code: true,
          name: true,
          members: { select: { studentId: true, approvedAt: true } },
          assignments: { select: { examId: true, assignedById: true } },
        },
      });
      if (!group) return { status: "NOT_FOUND" as const };
      const target = targetId
        ? await tx.group.findUnique({ where: { id: targetId }, select: { name: true } })
        : null;
      if (targetId && !target) return { status: "NO_TARGET" as const };

      const approved = group.members.filter((m) => m.approvedAt !== null);
      await tx.examAssignment.createMany({
        data: group.assignments.flatMap((a) =>
          approved.map((m) => ({
            examId: a.examId,
            studentId: m.studentId,
            assignedById: a.assignedById,
          })),
        ),
        skipDuplicates: true,
      });
      if (targetId) {
        // Someone still waiting here waits there too.
        await tx.groupMember.createMany({
          data: group.members.map((m) => ({
            groupId: targetId,
            studentId: m.studentId,
            approvedAt: m.approvedAt,
          })),
          skipDuplicates: true,
        });
        await tx.groupMember.updateMany({
          where: {
            groupId: targetId,
            studentId: { in: approved.map((m) => m.studentId) },
            approvedAt: null,
          },
          data: { approvedAt: new Date() },
        });
      }
      await tx.group.delete({ where: { id: groupId } });
      if (!targetId) {
        // They write a new batch at their next sign-in; until then nobody has to check them.
        await tx.user.updateMany({
          where: {
            id: { in: group.members.map((m) => m.studentId) },
            groupMemberships: { none: {} },
          },
          data: { batchText: null },
        });
      }
      return {
        status: "OK" as const,
        code: group.code,
        name: group.name,
        students: group.members.length,
        targetName: target?.name ?? null,
      };
    },
    { timeout: 20_000 },
  );
}
