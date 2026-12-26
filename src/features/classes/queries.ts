import "server-only";
import { examPhase } from "@/lib/exams/phase";
import { decimalString } from "@/lib/questions/persist";
import { db } from "@/lib/server/db";

/**
 * The courses an administrator assigned to a teacher (SubjectTeacher), with a few counts. They are
 * not needed to create exams: every approved teacher may use the courses of any batch.
 */
export async function listTeacherClasses(teacherId: string) {
  const rows = await db.subjectTeacher.findMany({
    where: { teacherId, subject: { archived: false } },
    orderBy: { subject: { code: "asc" } },
    select: {
      subject: {
        select: {
          id: true,
          code: true,
          name: true,
          description: true,
          _count: { select: { teachers: true } },
          exams: {
            where: { createdById: teacherId, status: { not: "ARCHIVED" } },
            select: { id: true },
          },
        },
      },
    },
  });
  return rows.map(({ subject: { exams, _count, ...s } }) => ({
    ...s,
    teacherCount: _count.teachers,
    examCount: exams.length,
  }));
}

export type TeacherClass = Awaited<ReturnType<typeof listTeacherClasses>>[number];

/** One class the teacher teaches: details, co-teachers, linked batches and their own exams. */
export async function getTeacherClass(teacherId: string, subjectId: string, now: Date) {
  const subject = await db.subject.findFirst({
    where: { id: subjectId, archived: false, teachers: { some: { teacherId } } },
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      teachers: {
        orderBy: { teacher: { name: "asc" } },
        select: { teacher: { select: { id: true, name: true, email: true } } },
      },
      groups: {
        orderBy: { group: { name: "asc" } },
        select: {
          group: {
            select: {
              id: true,
              name: true,
              code: true,
              _count: { select: { members: { where: { approvedAt: { not: null } } } } },
            },
          },
        },
      },
      exams: {
        where: { createdById: teacherId },
        orderBy: { startsAt: "desc" },
        select: {
          id: true,
          title: true,
          status: true,
          startsAt: true,
          endsAt: true,
          durationMinutes: true,
          totalMarks: true,
          _count: { select: { questions: true, attempts: true } },
        },
      },
    },
  });
  if (!subject) return null;
  return {
    ...subject,
    teachers: subject.teachers.map((t) => t.teacher),
    groups: subject.groups.map((g) => g.group),
    exams: subject.exams.map((e) => ({
      ...e,
      phase: examPhase(e, now),
      totalMarks: decimalString(e.totalMarks),
    })),
  };
}

export type TeacherClassDetail = NonNullable<Awaited<ReturnType<typeof getTeacherClass>>>;
