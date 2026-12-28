import "server-only";
import { finalizeExpiredAttempts } from "@/features/attempts/attempt-service";
import { ensureResults } from "@/features/grading/grading-service";
import {
  CLASS_TESTS,
  classTestMarks,
  type ClassTestMarks,
  type CountedExam,
} from "@/lib/domain/course-total";
import { assignableGroupsWhere } from "@/features/exams/queries";
import { decimalString } from "@/lib/questions/persist";
import { attemptRelease, isExamWindowOver } from "@/lib/results/visibility";
import { db } from "@/lib/server/db";

type ExamRow = Awaited<ReturnType<typeof loadExams>>[number];

/** Class tests given to these batches or straight to these students. */
function loadExams(where: { groupIds: string[]; subjectIds: string[]; studentIds: string[] }) {
  const students = { in: where.studentIds };
  const assigned = { OR: [{ groupId: { in: where.groupIds } }, { studentId: students }] };
  return db.exam.findMany({
    where: {
      subjectId: { in: where.subjectIds },
      courseRole: { in: [...CLASS_TESTS] },
      status: { in: ["PUBLISHED", "ARCHIVED"] },
      assignments: { some: assigned },
    },
    select: {
      id: true,
      subjectId: true,
      courseRole: true,
      endsAt: true,
      resultsVisibility: true,
      resultsPublishedAt: true,
      assignments: { where: assigned, select: { groupId: true, studentId: true } },
      attempts: {
        where: { studentId: students },
        select: {
          studentId: true,
          submitReason: true,
          result: { select: { status: true, percentage: true, score: true, maxScore: true } },
        },
      },
    },
  });
}

/** The exams as they apply to one student of one batch: only what that student may see counts. */
function countedFor(
  exams: ExamRow[],
  who: { groupId: string; subjectId: string; studentId: string },
  now: Date,
): CountedExam[] {
  return exams
    .filter(
      (e) =>
        e.subjectId === who.subjectId &&
        e.assignments.some((a) => a.groupId === who.groupId || a.studentId === who.studentId),
    )
    .map((e) => ({
      role: e.courseRole,
      closed: isExamWindowOver(e, now),
      attempts: e.attempts
        .filter((a) => a.studentId === who.studentId)
        .map((a) => ({
          result:
            a.result?.status === "FINAL" && attemptRelease(e, a.submitReason, now).released
              ? {
                  percentage: decimalString(a.result.percentage),
                  score: decimalString(a.result.score),
                  maxScore: decimalString(a.result.maxScore),
                }
              : null,
        })),
    }));
}

export type StudentCourseTotal = { groupId: string; groupName: string; marks: ClassTestMarks };

/**
 * The class test marks of a student per course, one for each approved batch that takes the course. Call
 * after `listStudentResults`, which closes and marks attempts whose time ran out.
 */
export async function getStudentCourseTotals(studentId: string, now: Date) {
  const groups = await db.group.findMany({
    where: { members: { some: { studentId, approvedAt: { not: null } } } },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      subjects: {
        where: { subject: { archived: false } },
        select: { subject: { select: { id: true, classTestPercent: true } } },
      },
    },
  });
  const byCourse = new Map<string, StudentCourseTotal[]>();
  const subjectIds = [...new Set(groups.flatMap((g) => g.subjects.map((s) => s.subject.id)))];
  if (subjectIds.length === 0) return byCourse;
  const exams = await loadExams({
    groupIds: groups.map((g) => g.id),
    subjectIds,
    studentIds: [studentId],
  });
  for (const group of groups) {
    for (const { subject } of group.subjects) {
      const counted = countedFor(
        exams,
        { groupId: group.id, subjectId: subject.id, studentId },
        now,
      );
      if (counted.length === 0) continue;
      const list = byCourse.get(subject.id) ?? [];
      list.push({
        groupId: group.id,
        groupName: group.name,
        marks: classTestMarks(counted, subject.classTestPercent),
      });
      byCourse.set(subject.id, list);
    }
  }
  return byCourse;
}

/**
 * Every approved student of a batch with their class test marks in one of its courses, whoever made the
 * exams. Only for teachers (they may open every batch); the caller checks the role.
 */
export async function getBatchCourseTotals(groupId: string, subjectId: string, now: Date) {
  const group = await db.group.findFirst({
    where: { id: groupId, ...assignableGroupsWhere(), subjects: { some: { subjectId } } },
    select: {
      id: true,
      name: true,
      subjects: {
        where: { subjectId },
        select: {
          subject: { select: { id: true, code: true, name: true, classTestPercent: true } },
        },
      },
      members: {
        where: { approvedAt: { not: null } },
        orderBy: { student: { name: "asc" } },
        select: { student: { select: { id: true, name: true, email: true, studentNo: true } } },
      },
    },
  });
  const course = group?.subjects[0]?.subject;
  if (!group || !course) return null;
  const students = group.members.map((m) => m.student);
  const where = {
    groupIds: [groupId],
    subjectIds: [subjectId],
    studentIds: students.map((s) => s.id),
  };
  let exams = await loadExams(where);
  let changed = 0;
  for (const { id } of exams) {
    changed += await finalizeExpiredAttempts(db, { examId: id }, now);
    changed += await ensureResults(db, { examId: id });
  }
  if (changed > 0) exams = await loadExams(where);
  return {
    batch: { id: group.id, name: group.name },
    course,
    hasExams: exams.length > 0,
    rows: students.map((student) => ({
      student,
      marks: classTestMarks(
        countedFor(exams, { groupId, subjectId, studentId: student.id }, now),
        course.classTestPercent,
      ),
    })),
  };
}
