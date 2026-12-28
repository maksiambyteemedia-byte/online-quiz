import "server-only";
import type { NotificationType, Prisma, PrismaClient } from "@/generated/prisma/client";
import { getSetting } from "@/features/settings/settings";
import { getEnv } from "@/lib/env";
import { notificationEmail } from "@/lib/email/templates";
import {
  answersToMarkMessage,
  attemptReopenedMessage,
  answersToMarkPrefix,
  dedupeKeys,
  examAssignedMessage,
  examStartingMessage,
  NOTIFICATION_CTA,
  resultChangedMessage,
  resultMarkedMessage,
  resultNotice,
  resultsPublishedMessage,
  teacherSignedUpMessage,
  teacherApprovedMessage,
  batchRequestMessage,
  type NotificationMessage,
} from "@/lib/notifications/messages";
import { formatDuration } from "@/lib/domain/timing";
import { decimalString } from "@/lib/questions/persist";
import { attemptRelease, isExamWindowOver, isResultReleased } from "@/lib/results/visibility";
import { waitingStudentWhere } from "@/lib/groups/waiting";
import { sendEmail } from "@/lib/server/email";

/**
 * In-app notifications with an email copy. Creating is idempotent: every notice has a dedupe
 * key, so calling a producer twice (an action and the daily cron, a retry, a double click)
 * never notifies anyone twice. Emails are sent after the response (see `queueEmails`) and the
 * daily cron retries failures. The DB client is passed in so the cron and actions share code.
 */
type Db = PrismaClient;

type Draft = NotificationMessage & { userId: string; type: NotificationType; dedupeKey: string };

/** Emails that fail are retried by the cron for this long, then left as FAILED. */
const RETRY_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
/** The cron leaves fresh PENDING emails to the request that created them. */
const PENDING_GRACE_MS = 10 * 60 * 1000;
const MAX_ERROR_LENGTH = 500;

export async function createNotifications(db: Db, drafts: readonly Draft[]): Promise<string[]> {
  if (drafts.length === 0) return [];
  const ids: string[] = [];
  for (let i = 0; i < drafts.length; i += 500) {
    const created = await db.notification.createManyAndReturn({
      data: drafts.slice(i, i + 500).map((d) => ({
        userId: d.userId,
        type: d.type,
        title: d.title.slice(0, 200),
        body: d.body.slice(0, 2000),
        link: d.link,
        dedupeKey: d.dedupeKey,
      })),
      skipDuplicates: true,
      select: { id: true },
    });
    ids.push(...created.map((c) => c.id));
  }
  return ids;
}

/** Active, verified students assigned to the exam directly or through a class. */
async function assignedStudents(db: Db, examId: string) {
  return db.user.findMany({
    where: {
      role: { name: "STUDENT" },
      status: "ACTIVE",
      emailVerifiedAt: { not: null },
      OR: [
        { assignmentsAsStudent: { some: { examId } } },
        {
          groupMemberships: {
            some: { approvedAt: { not: null }, group: { assignments: { some: { examId } } } },
          },
        },
      ],
    },
    select: { id: true },
  });
}

const EXAM_INFO = {
  id: true,
  title: true,
  status: true,
  startsAt: true,
  endsAt: true,
  durationMinutes: true,
  totalMarks: true,
  resultsVisibility: true,
  resultsPublishedAt: true,
  subject: { select: { code: true } },
} as const;

function examInfo<T extends { subject: { code: string }; totalMarks: { toString(): string } }>(
  exam: T,
) {
  return { ...exam, subjectCode: exam.subject.code, marks: decimalString(exam.totalMarks) };
}

/** "New exam" for every assigned student of a published exam that has not closed yet. */
export async function notifyExamAssigned(db: Db, examId: string, now: Date): Promise<string[]> {
  const exam = await db.exam.findUnique({ where: { id: examId }, select: EXAM_INFO });
  if (!exam || exam.status !== "PUBLISHED" || exam.endsAt.getTime() <= now.getTime()) return [];
  const timeZone = await getSetting("app.timezone");
  const message = examAssignedMessage(examInfo(exam), now, timeZone);
  const students = await assignedStudents(db, examId);
  return createNotifications(
    db,
    students.map((s) => ({
      ...message,
      userId: s.id,
      type: "EXAM_ASSIGNED",
      dedupeKey: dedupeKeys.examAssigned(examId, s.id),
    })),
  );
}

/**
 * "New exam" for one student who was not reachable when the exam was assigned: someone who
 * picked an already invited batch at sign-up and has just confirmed their email.
 */
export async function notifyStudentOfOpenExams(
  db: Db,
  studentId: string,
  now: Date,
): Promise<string[]> {
  const student = await db.user.findFirst({
    where: {
      id: studentId,
      role: { name: "STUDENT" },
      status: "ACTIVE",
      emailVerifiedAt: { not: null },
    },
    select: { id: true },
  });
  if (!student) return [];
  const exams = await db.exam.findMany({
    where: {
      status: "PUBLISHED",
      endsAt: { gt: now },
      assignments: {
        some: {
          OR: [
            { studentId },
            { group: { members: { some: { studentId, approvedAt: { not: null } } } } },
          ],
        },
      },
    },
    select: EXAM_INFO,
  });
  if (exams.length === 0) return [];
  const timeZone = await getSetting("app.timezone");
  return createNotifications(
    db,
    exams.map((exam) => ({
      ...examAssignedMessage(examInfo(exam), now, timeZone),
      userId: student.id,
      type: "EXAM_ASSIGNED",
      dedupeKey: dedupeKeys.examAssigned(exam.id, student.id),
    })),
  );
}

/** "New teacher" for every active admin, once a teacher who needs approval confirms their email. */
export async function notifyTeacherSignedUp(db: Db, teacherId: string): Promise<string[]> {
  const teacher = await db.user.findFirst({
    where: {
      id: teacherId,
      role: { name: "TEACHER" },
      approvedAt: null,
      emailVerifiedAt: { not: null },
    },
    select: { id: true, name: true, email: true },
  });
  if (!teacher) return [];
  const message = teacherSignedUpMessage(teacher);
  const admins = await db.user.findMany({
    where: { role: { name: "ADMIN" }, status: "ACTIVE" },
    select: { id: true },
  });
  return createNotifications(
    db,
    admins.map((a) => ({
      ...message,
      userId: a.id,
      type: "SYSTEM",
      dedupeKey: dedupeKeys.teacherSignedUp(teacher.id, a.id),
    })),
  );
}

/** Tells every active admin about a confirmed student who waits to be let into a batch. */
export async function notifyBatchRequest(db: Db, studentId: string): Promise<string[]> {
  const student = await db.user.findFirst({
    where: { id: studentId, emailVerifiedAt: { not: null }, ...waitingStudentWhere() },
    select: {
      name: true,
      email: true,
      studentNo: true,
      batchText: true,
      groupMemberships: {
        where: { approvedAt: null },
        select: { group: { select: { id: true, name: true } } },
      },
    },
  });
  if (!student) return [];
  const group = student.groupMemberships[0]?.group;
  const admins = await db.user.findMany({
    where: { role: { name: "ADMIN" }, status: "ACTIVE" },
    select: { id: true },
  });
  return createNotifications(
    db,
    admins.map((a) => ({
      ...batchRequestMessage(student, student.batchText ?? group?.name ?? ""),
      userId: a.id,
      type: "SYSTEM" as const,
      dedupeKey: dedupeKeys.batchRequest(group?.id ?? "unknown", studentId, a.id),
    })),
  );
}

/** Tells a teacher that they can sign in now. */
export async function notifyTeacherApproved(db: Db, teacherId: string): Promise<string[]> {
  return createNotifications(db, [
    {
      ...teacherApprovedMessage(),
      userId: teacherId,
      type: "SYSTEM",
      dedupeKey: dedupeKeys.teacherApproved(teacherId),
    },
  ]);
}

/**
 * "Results available" for every student with a completely marked attempt, once results are
 * visible. A student who still waits for a mark, or was already told "Result ready", is left out:
 * the first gets "Result ready" when marking is done.
 */
export async function notifyResultsPublished(db: Db, examId: string, now: Date): Promise<string[]> {
  const exam = await db.exam.findUnique({ where: { id: examId }, select: EXAM_INFO });
  if (!exam || exam.status === "DRAFT" || !isResultReleased(exam, now)) return [];
  const message = resultsPublishedMessage({ ...exam, subjectCode: exam.subject.code });
  // An exam closed for leaving is shown to its student only after the window.
  const visible: Prisma.AttemptWhereInput = {
    examId,
    result: { status: "FINAL" },
    ...(isExamWindowOver(exam, now)
      ? {}
      : { OR: [{ submitReason: null }, { submitReason: { not: "VIOLATION" } }] }),
  };
  const students = await db.user.findMany({
    where: {
      status: "ACTIVE",
      attempts: { some: visible },
    },
    select: {
      id: true,
      attempts: { where: visible, select: { id: true } },
    },
  });
  const told = await sentKeys(
    db,
    students.flatMap((s) => s.attempts.map((a) => dedupeKeys.resultMarked(a.id))),
  );
  const waiting = students.filter(
    (s) => !s.attempts.every((a) => told.has(dedupeKeys.resultMarked(a.id))),
  );
  return createNotifications(
    db,
    waiting.map((s) => ({
      ...message,
      userId: s.id,
      type: "RESULT_PUBLISHED",
      dedupeKey: dedupeKeys.resultsPublished(examId, s.id),
    })),
  );
}

/** Which of these notices exist already. */
async function sentKeys(db: Db, keys: readonly string[]): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const rows = await db.notification.findMany({
    where: { dedupeKey: { in: [...keys] } },
    select: { dedupeKey: true },
  });
  return new Set(rows.map((r) => r.dedupeKey));
}

/**
 * Tells the student that an attempt is completely marked, or that its marks changed since they
 * were told. Nothing is sent while results are hidden: "Results available" tells them later.
 */
export async function notifyResultMarked(
  db: Db,
  attemptId: string,
  now: Date,
  change: { wasFinal: boolean; scoreChanged: boolean } = { wasFinal: false, scoreChanged: false },
): Promise<string[]> {
  const attempt = await db.attempt.findUnique({
    where: { id: attemptId },
    select: {
      studentId: true,
      submitReason: true,
      student: { select: { status: true } },
      result: { select: { status: true } },
      exam: { select: EXAM_INFO },
    },
  });
  if (
    !attempt ||
    attempt.result?.status !== "FINAL" ||
    attempt.student.status !== "ACTIVE" ||
    !attemptRelease(attempt.exam, attempt.submitReason, now).released
  ) {
    return [];
  }
  const exam = { ...attempt.exam, subjectCode: attempt.exam.subject.code };
  const readyKey = dedupeKeys.resultMarked(attemptId);
  const publishedKey = dedupeKeys.resultsPublished(exam.id, attempt.studentId);
  const sent = await sentKeys(db, [readyKey, publishedKey]);
  const notice = resultNotice({
    readySent: sent.has(readyKey),
    publishedSent: sent.has(publishedKey),
    ...change,
  });
  if (notice === null) return [];
  return createNotifications(db, [
    {
      ...(notice === "ready"
        ? resultMarkedMessage(exam, attemptId)
        : resultChangedMessage(exam, attemptId)),
      userId: attempt.studentId,
      type: "RESULT_PUBLISHED",
      dedupeKey: notice === "ready" ? readyKey : dedupeKeys.resultChanged(attemptId, now),
    },
  ]);
}

/** Tells the student that they can continue an exam they were closed out of. */
export async function notifyAttemptReopened(
  db: Db,
  attemptId: string,
  now: Date,
): Promise<string[]> {
  const attempt = await db.attempt.findUnique({
    where: { id: attemptId },
    select: { studentId: true, resumeMs: true, exam: { select: EXAM_INFO } },
  });
  if (!attempt || attempt.resumeMs === null) return [];
  const exam = { ...attempt.exam, subjectCode: attempt.exam.subject.code };
  return createNotifications(db, [
    {
      ...attemptReopenedMessage(exam, formatDuration(attempt.resumeMs)),
      userId: attempt.studentId,
      type: "EXAM_ASSIGNED",
      dedupeKey: dedupeKeys.attemptReopened(attemptId, now),
    },
  ]);
}

/**
 * "Result ready" for complete results nobody was told about, in exams that publish on their own:
 * attempts that ran out of time and were closed by a page view or the daily job. Only exams with
 * a kind, so results students have long seen in older exams stay quiet.
 */
export async function notifyUnannouncedResults(
  db: Db,
  where: { examId?: string; attemptId?: string },
  now: Date,
): Promise<string[]> {
  const attempts = await db.attempt.findMany({
    where: {
      ...(where.attemptId ? { id: where.attemptId } : {}),
      submittedAt: { gt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) },
      result: { status: "FINAL" },
      exam: {
        kind: { not: null },
        resultsVisibility: "IMMEDIATE",
        ...(where.examId ? { id: where.examId } : {}),
      },
    },
    select: { id: true },
    orderBy: { submittedAt: "desc" },
    take: 2000,
  });
  const sent = await sentKeys(
    db,
    attempts.map((a) => dedupeKeys.resultMarked(a.id)),
  );
  const ids: string[] = [];
  for (const { id } of attempts) {
    if (!sent.has(dedupeKeys.resultMarked(id)))
      ids.push(...(await notifyResultMarked(db, id, now)));
  }
  return ids;
}

/**
 * "Answers to mark" for the teacher of each exam with written answers only a teacher can mark.
 * With AI marking on, answers the AI has yet to look at do not count.
 *
 * With `attemptId`: that attempt was closed just now. Without (daily): exams whose newest waiting
 * answers came in after the last notice, e.g. attempts that simply ran out of time.
 */
export async function notifyAnswersToMark(
  db: Db,
  where: { attemptId?: string },
  now: Date,
  aiOn: boolean,
): Promise<string[]> {
  const waiting: Prisma.AnswerWhereInput = {
    gradingStatus: "PENDING_MANUAL",
    ...(aiOn
      ? {
          OR: [
            { aiFlag: { not: null } },
            { attempt: { exam: { kind: null } } },
            { attempt: { exam: { kind: "MCQ" } } },
          ],
        }
      : {}),
  };
  const attempts = await db.attempt.findMany({
    where: {
      ...(where.attemptId
        ? { id: where.attemptId }
        : { submittedAt: { gt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) } }),
      status: { not: "IN_PROGRESS" },
      answers: { some: waiting },
      exam: { createdBy: { status: "ACTIVE" } },
    },
    select: {
      submittedAt: true,
      exam: {
        select: { id: true, title: true, createdById: true, subject: { select: { code: true } } },
      },
    },
    // The first row of each exam is its newest.
    orderBy: { submittedAt: "desc" },
    distinct: ["examId"],
  });
  const ids: string[] = [];
  for (const { exam, submittedAt } of attempts) {
    if (!where.attemptId && submittedAt) {
      const told = await db.notification.count({
        where: {
          userId: exam.createdById,
          dedupeKey: { startsWith: answersToMarkPrefix(exam.id) },
          createdAt: { gte: submittedAt },
        },
      });
      if (told > 0) continue;
    }
    ids.push(
      ...(await createNotifications(db, [
        {
          ...answersToMarkMessage({ ...exam, subjectCode: exam.subject.code }),
          userId: exam.createdById,
          type: "SYSTEM",
          dedupeKey: dedupeKeys.answersToMark(exam.id, now),
        },
      ])),
    );
  }
  return ids;
}

/** Daily: exams opening within 24 hours, for assigned students (cron). */
export async function notifyExamsStartingSoon(db: Db, now: Date): Promise<string[]> {
  const exams = await db.exam.findMany({
    where: {
      status: "PUBLISHED",
      startsAt: { gt: now, lte: new Date(now.getTime() + 24 * 60 * 60 * 1000) },
    },
    select: EXAM_INFO,
    take: 200,
  });
  const timeZone = await getSetting("app.timezone");
  const ids: string[] = [];
  for (const exam of exams) {
    const message = examStartingMessage(examInfo(exam), timeZone);
    const students = await assignedStudents(db, exam.id);
    ids.push(
      ...(await createNotifications(
        db,
        students.map((s) => ({
          ...message,
          userId: s.id,
          type: "EXAM_STARTING",
          dedupeKey: dedupeKeys.examStarting(exam.id, s.id),
        })),
      )),
    );
  }
  return ids;
}

/** Daily: "results available" for exams whose results became visible when their window closed. */
export async function notifyAutomaticReleases(db: Db, now: Date): Promise<string[]> {
  const exams = await db.exam.findMany({
    where: {
      status: { in: ["PUBLISHED", "ARCHIVED"] },
      resultsVisibility: "AFTER_CLOSE",
      endsAt: { lte: now, gt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) },
    },
    select: { id: true },
    take: 200,
  });
  const ids: string[] = [];
  for (const exam of exams) ids.push(...(await notifyResultsPublished(db, exam.id, now)));
  return ids;
}

/**
 * Sends the email copy of the given notifications (or, without ids, of every PENDING one older
 * than a few minutes and every recent FAILED one — the cron's retry). Never throws.
 */
export async function deliverNotificationEmails(
  db: Db,
  options: { ids?: readonly string[]; now?: Date; limit?: number } = {},
): Promise<{ sent: number; failed: number; skipped: number }> {
  const now = options.now ?? new Date();
  const outcome = { sent: 0, failed: 0, skipped: 0 };
  try {
    const where = options.ids
      ? { id: { in: [...options.ids] }, emailStatus: "PENDING" as const }
      : {
          createdAt: { gt: new Date(now.getTime() - RETRY_WINDOW_MS) },
          OR: [
            {
              emailStatus: "PENDING" as const,
              createdAt: { lt: new Date(now.getTime() - PENDING_GRACE_MS) },
            },
            { emailStatus: "FAILED" as const },
          ],
        };
    const pending = await db.notification.findMany({
      where,
      orderBy: { createdAt: "asc" },
      take: options.limit ?? 500,
      select: {
        id: true,
        type: true,
        title: true,
        body: true,
        link: true,
        user: { select: { email: true, name: true, status: true } },
      },
    });
    if (pending.length === 0) return outcome;

    const enabled = await getSetting("email.enabled");
    const { appUrl } = getEnv();
    for (const n of pending) {
      if (!enabled || n.user.status !== "ACTIVE") {
        await db.notification.update({
          where: { id: n.id },
          data: { emailStatus: "SKIPPED", emailError: enabled ? "account suspended" : "disabled" },
        });
        outcome.skipped++;
        continue;
      }
      const result = await sendEmail(
        n.user.email,
        notificationEmail({
          name: n.user.name,
          title: n.title,
          body: n.body,
          url: `${appUrl}${n.link ?? "/dashboard"}`,
          cta: NOTIFICATION_CTA[n.type],
        }),
      );
      await db.notification.update({
        where: { id: n.id },
        data:
          result.status === "SENT"
            ? { emailStatus: "SENT", emailSentAt: new Date(), emailError: null }
            : result.status === "SKIPPED"
              ? { emailStatus: "SKIPPED", emailError: result.reason }
              : { emailStatus: "FAILED", emailError: result.error.slice(0, MAX_ERROR_LENGTH) },
      });
      if (result.status === "SENT") outcome.sent++;
      else if (result.status === "SKIPPED") outcome.skipped++;
      else outcome.failed++;
    }
  } catch (error) {
    console.error("[notifications] email delivery failed", error);
  }
  return outcome;
}
