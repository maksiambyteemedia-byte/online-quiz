import type { Prisma } from "@/generated/prisma/client";

/**
 * The courses an approved teacher may create an exam in. Inside a batch: any course of that batch.
 * Without a batch: any course that is in some batch, or that an administrator gave them.
 */
export function examCourseWhere(teacherId: string, groupId?: string): Prisma.SubjectWhereInput {
  if (groupId) return { archived: false, groups: { some: { groupId } } };
  return {
    archived: false,
    OR: [{ groups: { some: {} } }, { teachers: { some: { teacherId } } }],
  };
}
