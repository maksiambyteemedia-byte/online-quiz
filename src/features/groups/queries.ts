import "server-only";
import { waitingStudentWhere } from "@/lib/groups/waiting";
import type { CurrentUser } from "@/lib/rbac/access";
import { db } from "@/lib/server/db";
import { assignableGroupsWhere } from "@/features/exams/queries";
import { examPhase } from "@/lib/exams/phase";

/** A batch's courses, in order. */
const COURSES = {
  orderBy: { subject: { code: "asc" } },
  select: { subject: { select: { id: true, code: true, name: true } } },
} as const;

const APPROVED = { approvedAt: { not: null } } as const;

/** Every batch: an approved teacher may open any of them. `isMine` ones can also be changed. */
export async function listTeacherGroups(user: CurrentUser) {
  const groups = await db.group.findMany({
    where: assignableGroupsWhere(),
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      code: true,
      description: true,
      createdById: true,
      createdBy: { select: { name: true } },
      subjects: COURSES,
      _count: { select: { members: { where: APPROVED } } },
    },
  });
  return groups.map((g) => ({ ...g, isMine: g.createdById === user.id }));
}

export type TeacherGroup = Awaited<ReturnType<typeof listTeacherGroups>>[number];

/** One batch as a teacher sees it: approved students, courses, and their own exams for it. */
export async function getTeacherGroup(user: CurrentUser, groupId: string, now: Date) {
  const group = await db.group.findFirst({
    where: { id: groupId, ...assignableGroupsWhere() },
    select: {
      id: true,
      name: true,
      code: true,
      createdById: true,
      subjects: { ...COURSES, where: { subject: { archived: false } } },
      members: {
        where: APPROVED,
        orderBy: { student: { name: "asc" } },
        select: {
          student: { select: { id: true, name: true, email: true, studentNo: true } },
        },
      },
    },
  });
  if (!group) return null;
  const exams = await db.exam.findMany({
    where: {
      createdById: user.id,
      status: { not: "ARCHIVED" },
      assignments: { some: { groupId } },
    },
    orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      title: true,
      status: true,
      startsAt: true,
      endsAt: true,
      subject: { select: { code: true } },
    },
  });
  return {
    id: group.id,
    name: group.name,
    code: group.code,
    isMine: group.createdById === user.id,
    courses: group.subjects.map((s) => s.subject),
    students: group.members.map((m) => m.student),
    exams: exams.map((e) => ({ ...e, phase: examPhase(e, now) })),
  };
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
          student: {
            select: {
              id: true,
              name: true,
              email: true,
              status: true,
              studentNo: true,
              batchText: true,
              department: { select: { name: true } },
            },
          },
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

/** Students an administrator still has to check, confirmed emails first, and every batch. */
export async function listWaitingStudents() {
  const [rows, batches] = await Promise.all([
    db.user.findMany({
      where: waitingStudentWhere(),
      orderBy: { createdAt: "asc" },
      take: 200,
      select: {
        id: true,
        name: true,
        email: true,
        studentNo: true,
        batchText: true,
        emailVerifiedAt: true,
        department: { select: { name: true } },
        groupMemberships: { where: { approvedAt: null }, select: { groupId: true } },
      },
    }),
    db.group.findMany({
      orderBy: [{ name: "asc" }, { code: "asc" }],
      select: { id: true, name: true, code: true },
    }),
  ]);
  const students = rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    studentNo: r.studentNo,
    batchText: r.batchText,
    department: r.department?.name ?? null,
    emailConfirmed: r.emailVerifiedAt !== null,
    groupId: r.groupMemberships[0]?.groupId ?? null,
  }));
  students.sort((a, b) => Number(b.emailConfirmed) - Number(a.emailConfirmed));
  return { students, batches };
}

export type WaitingStudent = Awaited<ReturnType<typeof listWaitingStudents>>["students"][number];
