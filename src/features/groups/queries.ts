import "server-only";
import type { CurrentUser } from "@/lib/rbac/access";
import { db } from "@/lib/server/db";
import { teachesAnyClass } from "@/features/classes/queries";
import { assignableGroupsWhere } from "@/features/exams/queries";

/** A batch's courses, in order. */
const COURSES = {
  orderBy: { subject: { code: "asc" } },
  select: { subject: { select: { id: true, code: true, name: true } } },
} as const;

/**
 * Own batches (manageable) plus batches the teacher may invite (view only). A teacher without
 * any class yet sees only their own (none, since creating one needs a class).
 */
export async function listTeacherGroups(user: CurrentUser) {
  const groups = await db.group.findMany({
    where: (await teachesAnyClass(user.id)) ? assignableGroupsWhere() : { createdById: user.id },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      code: true,
      description: true,
      createdById: true,
      createdBy: { select: { name: true } },
      subjects: COURSES,
      _count: { select: { members: true, assignments: true } },
    },
  });
  return groups.map((g) => ({ ...g, isMine: g.createdById === user.id }));
}

export async function getGroupForManage(user: CurrentUser, groupId: string) {
  const group = await db.group.findFirst({
    where: user.role === "ADMIN" ? { id: groupId } : { id: groupId, createdById: user.id },
    select: {
      id: true,
      name: true,
      code: true,
      description: true,
      subjects: COURSES,
      members: {
        orderBy: { student: { name: "asc" } },
        select: {
          joinedAt: true,
          approvedAt: true,
          student: { select: { id: true, name: true, email: true, status: true } },
        },
      },
      _count: { select: { assignments: true } },
    },
  });
  return group;
}

export type ManagedGroup = NonNullable<Awaited<ReturnType<typeof getGroupForManage>>>;

/** Every batch, for the admin area. */
export function listAllGroups() {
  return db.group.findMany({
    orderBy: [{ name: "asc" }],
    take: 1000,
    select: {
      id: true,
      name: true,
      code: true,
      createdBy: { select: { name: true } },
      subjects: COURSES,
      _count: { select: { members: true, assignments: true } },
      members: { where: { approvedAt: null }, select: { studentId: true } },
    },
  });
}

/** Every other batch, to move a student to. */
export function listMoveTargets(groupId: string) {
  return db.group.findMany({
    where: { id: { not: groupId } },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true },
  });
}

/** Whether sign-up has to ask students for a batch number. */
export async function hasSignupBatches(): Promise<boolean> {
  return (await db.group.count()) > 0;
}
