import "server-only";
import { waitingStudentWhere } from "@/lib/groups/waiting";
import { db } from "@/lib/server/db";

export async function getAdminOverview(now: Date) {
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const [openExams, attemptsThisWeek, failedEmails] = await Promise.all([
    db.exam.count({ where: { status: "PUBLISHED", startsAt: { lte: now }, endsAt: { gt: now } } }),
    db.attempt.count({ where: { startedAt: { gte: weekAgo } } }),
    db.notification.count({ where: { emailStatus: "FAILED" } }),
  ]);
  const [byRole, subjects, groups, pendingVerification, waitingStudents, recentUsers] =
    await Promise.all([
      db.user.groupBy({ by: ["roleId"], _count: { _all: true } }),
      db.subject.count({ where: { archived: false } }),
      db.group.count(),
      db.user.count({ where: { emailVerifiedAt: null } }),
      db.user.count({ where: waitingStudentWhere() }),
      db.user.findMany({
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          name: true,
          email: true,
          createdAt: true,
          role: { select: { name: true } },
        },
      }),
    ]);
  const roles = await db.role.findMany({ select: { id: true, name: true } });
  const countFor = (name: string) => {
    const role = roles.find((r) => r.name === name);
    return byRole.find((row) => row.roleId === role?.id)?._count._all ?? 0;
  };
  return {
    admins: countFor("ADMIN"),
    teachers: countFor("TEACHER"),
    students: countFor("STUDENT"),
    subjects,
    groups,
    pendingVerification,
    waitingStudents,
    recentUsers,
    openExams,
    attemptsThisWeek,
    failedEmails,
  };
}

export async function getTeacherOverview(teacherId: string) {
  const [bankCount, questionCount, subjects, groups] = await Promise.all([
    db.questionBank.count({ where: { ownerId: teacherId } }),
    db.question.count({ where: { bank: { ownerId: teacherId }, archived: false } }),
    db.subjectTeacher.findMany({
      where: { teacherId, subject: { archived: false } },
      orderBy: { subject: { code: "asc" } },
      select: {
        subject: {
          select: { id: true, code: true, name: true, _count: { select: { topics: true } } },
        },
      },
    }),
    db.group.findMany({
      where: { createdById: teacherId },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        code: true,
        _count: { select: { members: { where: { approvedAt: { not: null } } } } },
      },
    }),
  ]);
  return { bankCount, questionCount, subjects: subjects.map((s) => s.subject), groups };
}

async function writtenBatch(studentId: string): Promise<string | null> {
  const row = await db.user.findUnique({
    where: { id: studentId },
    select: { batchText: true },
  });
  return row?.batchText ?? null;
}

export async function getStudentOverview(studentId: string) {
  const memberships = await db.groupMember.findMany({
    where: { studentId },
    orderBy: { group: { name: "asc" } },
    select: {
      approvedAt: true,
      group: {
        select: {
          id: true,
          name: true,
          code: true,
          subjects: {
            where: { subject: { archived: false } },
            select: { subject: { select: { id: true, code: true, name: true } } },
          },
        },
      },
    },
  });
  const approved = memberships.filter((m) => m.approvedAt).map((m) => m.group);
  // A course two batches share is listed once.
  const courses = new Map(
    approved.flatMap((g) => g.subjects.map((s) => [s.subject.id, s.subject])),
  );
  return {
    groups: approved,
    courses: [...courses.values()].sort((a, b) => a.code.localeCompare(b.code)),
    waiting: memberships.filter((m) => !m.approvedAt).map((m) => m.group),
    /** What they wrote as their batch, when no batch was recognised in it yet. */
    batchText: memberships.length === 0 ? await writtenBatch(studentId) : null,
  };
}

/** A course of one of the student's (approved) batches, or null. */
export function getStudentCourse(studentId: string, subjectId: string) {
  return db.subject.findFirst({
    where: {
      id: subjectId,
      archived: false,
      groups: {
        some: { group: { members: { some: { studentId, approvedAt: { not: null } } } } },
      },
    },
    select: { id: true, code: true, name: true, description: true },
  });
}
