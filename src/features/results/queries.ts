import "server-only";
import { finalizeExpiredAttempts, timeLeftAtClose } from "@/features/attempts/attempt-service";
import { leaveLog } from "@/lib/domain/leave-log";
import { canReopenAttempt } from "@/lib/exams/attempt-rules";
import { ensureResults, gradeAttemptSafely } from "@/features/grading/grading-service";
import { isAiConfigured } from "@/lib/server/anthropic";
import { aiNotice, isAiMarkable, type AiFlag } from "@/lib/domain/ai-marking";
import { assignedToStudentWhere, readableExamWhere } from "@/lib/exams/access";
import { examPhase } from "@/lib/exams/phase";
import { parseStoredResponse } from "@/lib/exams/responses";
import { toQuestionImageView } from "@/lib/images/question-image-view";
import { toAnswerPhotoView } from "@/lib/images/answer-photo-view";
import { parseQuestionSnapshot } from "@/lib/exams/snapshot";
import { decimalString } from "@/lib/questions/persist";
import type { CurrentUser } from "@/lib/rbac/access";
import { countOutcomes } from "@/lib/results/outcome";
import { toReviewItem } from "@/lib/results/review";
import {
  attemptRelease,
  automaticReleaseAt,
  canReleaseResults,
  canWithdrawResults,
  isResultReleased,
  reviewAccess,
} from "@/lib/results/visibility";
import { failsForLeaving } from "@/lib/domain/leave";
import { db } from "@/lib/server/db";

type DecimalLike = { toString(): string };

const RESULT_SELECT = {
  score: true,
  maxScore: true,
  percentage: true,
  passed: true,
  status: true,
  correctCount: true,
  incorrectCount: true,
  unansweredCount: true,
} as const;

function resultView(
  result: {
    score: DecimalLike;
    maxScore: DecimalLike;
    percentage: DecimalLike;
    passed: boolean;
    status: "PROVISIONAL" | "FINAL";
    correctCount: number;
    incorrectCount: number;
    unansweredCount: number;
  },
  submitReason: string | null,
  exam: { failOnLeave: boolean },
) {
  return {
    score: decimalString(result.score),
    maxScore: decimalString(result.maxScore),
    percentage: decimalString(result.percentage),
    passed: result.passed,
    status: result.status,
    correctCount: result.correctCount,
    incorrectCount: result.incorrectCount,
    unansweredCount: result.unansweredCount,
    leftExam: failsForLeaving(submitReason, exam.failOnLeave),
  };
}

export type ResultView = ReturnType<typeof resultView>;

/** Answer photos as shown on result and grading pages (no bytes: they load by id). */
const PHOTO_SELECT = { id: true, width: true, height: true } as const;

const AI_SELECT = {
  aiMarks: true,
  aiReason: true,
  aiFlag: true,
  aiAttempts: true,
  aiStartedAt: true,
} as const;

/** What teachers see about the AI's work on one answer. */
function aiView(
  answer: {
    aiMarks: DecimalLike | null;
    aiReason: string | null;
    aiFlag: AiFlag | null;
    aiAttempts: number;
    aiStartedAt: Date | null;
  },
  waiting: boolean,
  question: { examKind: string | null; questionType: string; modelAnswer: string | null },
  now: Date,
) {
  return {
    marks: answer.aiMarks === null ? null : decimalString(answer.aiMarks),
    reason: answer.aiReason,
    notice: waiting
      ? aiNotice({
          markable: isAiMarkable(question),
          configured: isAiConfigured(),
          flag: answer.aiFlag,
          attempts: answer.aiAttempts,
          startedAt: answer.aiStartedAt,
          now,
        })
      : null,
  };
}

// ─────────────────────────────── Students ───────────────────────────────

/** A student's finished attempts. Scores are included only once the exam's results are released. */
export async function listStudentResults(studentId: string, now: Date) {
  await finalizeExpiredAttempts(db, { studentId }, now);
  await ensureResults(db, { studentId });
  const attempts = await db.attempt.findMany({
    where: { studentId, status: { not: "IN_PROGRESS" } },
    orderBy: [{ submittedAt: "desc" }, { attemptNo: "desc" }],
    take: 200,
    select: {
      id: true,
      attemptNo: true,
      status: true,
      submitReason: true,
      submittedAt: true,
      exam: {
        select: {
          id: true,
          title: true,
          endsAt: true,
          failOnLeave: true,
          resultsVisibility: true,
          resultsPublishedAt: true,
          subject: { select: { id: true, code: true, name: true } },
        },
      },
      result: { select: RESULT_SELECT },
    },
  });
  return attempts.map((a) => {
    const { released, availableAt } = attemptRelease(a.exam, a.submitReason, now);
    return {
      id: a.id,
      attemptNo: a.attemptNo,
      status: a.status,
      submitReason: a.submitReason,
      submittedAt: a.submittedAt,
      exam: { id: a.exam.id, title: a.exam.title, subject: a.exam.subject },
      released,
      availableAt,
      result: released && a.result ? resultView(a.result, a.submitReason, a.exam) : null,
    };
  });
}

export type StudentResultRow = Awaited<ReturnType<typeof listStudentResults>>[number];

/** Scores per attempt for the exam lobby (only when released). */
export async function getLobbyScores(studentId: string, examId: string, now: Date) {
  await ensureResults(db, { studentId, examId });
  const exam = await db.exam.findFirst({
    where: { id: examId, ...assignedToStudentWhere(studentId) },
    select: {
      endsAt: true,
      failOnLeave: true,
      resultsVisibility: true,
      resultsPublishedAt: true,
      attempts: {
        where: { studentId, status: { not: "IN_PROGRESS" } },
        select: { id: true, submitReason: true, result: { select: RESULT_SELECT } },
      },
    },
  });
  if (!exam)
    return { released: false, availableAt: null, byAttempt: new Map<string, ResultView>() };
  const released = isResultReleased(exam, now);
  const byAttempt = new Map<string, ResultView>();
  for (const a of exam.attempts) {
    if (a.result && attemptRelease(exam, a.submitReason, now).released)
      byAttempt.set(a.id, resultView(a.result, a.submitReason, exam));
  }
  return { released, availableAt: automaticReleaseAt(exam, now), byAttempt };
}

/** One attempt's result page for its student, filtered by the exam's release and review policy. */
export async function getStudentResult(studentId: string, attemptId: string, now: Date) {
  const head = await db.attempt.findFirst({
    where: { id: attemptId, studentId },
    select: { id: true, examId: true, status: true },
  });
  if (!head) return null;
  if (head.status === "IN_PROGRESS") {
    await finalizeExpiredAttempts(db, { examId: head.examId, studentId }, now);
  }

  let attempt = await loadStudentAttempt(attemptId);
  if (attempt.status !== "IN_PROGRESS" && !attempt.result) {
    await gradeAttemptSafely(db, attemptId);
    attempt = await loadStudentAttempt(attemptId);
  }
  const { exam } = attempt;
  const { released, availableAt } = attemptRelease(exam, attempt.submitReason, now);
  const access = reviewAccess({ released, reviewMode: exam.reviewMode });

  const reviewed = attempt.answers.map((a) =>
    toReviewItem(
      parseQuestionSnapshot(a.examQuestion.snapshot),
      { ...a, awardedMarks: a.awardedMarks === null ? null : decimalString(a.awardedMarks) },
      decimalString(a.examQuestion.marks),
      { answerKey: false },
    ),
  );
  const showScore = access.score && attempt.result !== null;

  return {
    attempt: {
      id: attempt.id,
      attemptNo: attempt.attemptNo,
      status: attempt.status,
      submitReason: attempt.submitReason,
      startedAt: attempt.startedAt,
      submittedAt: attempt.submittedAt,
    },
    exam: {
      id: exam.id,
      title: exam.title,
      subject: exam.subject,
      passMarks: decimalString(exam.passMarks),
    },
    released,
    availableAt,
    access,
    result:
      showScore && attempt.result ? resultView(attempt.result, attempt.submitReason, exam) : null,
    /** Outcome per question, with the score only (no answers are revealed by counting). */
    counts: showScore ? countOutcomes(reviewed.map((item) => item.outcome)) : null,
    items: access.responses ? reviewed : [],
  };
}

function loadStudentAttempt(attemptId: string) {
  return db.attempt.findUniqueOrThrow({
    where: { id: attemptId },
    select: {
      id: true,
      attemptNo: true,
      status: true,
      submitReason: true,
      startedAt: true,
      submittedAt: true,
      result: { select: RESULT_SELECT },
      exam: {
        select: {
          id: true,
          title: true,
          endsAt: true,
          passMarks: true,
          failOnLeave: true,
          resultsVisibility: true,
          resultsPublishedAt: true,
          reviewMode: true,
          subject: { select: { code: true, name: true } },
        },
      },
      answers: {
        orderBy: { position: "asc" },
        select: {
          id: true,
          position: true,
          optionOrder: true,
          response: true,
          gradingStatus: true,
          awardedMarks: true,
          feedback: true,
          aiReason: true,
          photos: { orderBy: { createdAt: "asc" }, select: PHOTO_SELECT },
          examQuestion: { select: { marks: true, snapshot: true } },
        },
      },
    },
  });
}

export type StudentResult = NonNullable<Awaited<ReturnType<typeof getStudentResult>>>;

// ─────────────────────────────── Teachers ───────────────────────────────

/** Every attempt of one of the teacher's exams, with scores, integrity flags and grading state. */
export async function getExamResults(user: CurrentUser, examId: string, now: Date) {
  const exam = await db.exam.findFirst({
    where: readableExamWhere(user, examId),
    select: {
      id: true,
      title: true,
      status: true,
      startsAt: true,
      endsAt: true,
      totalMarks: true,
      passMarks: true,
      failOnLeave: true,
      resultsVisibility: true,
      resultsPublishedAt: true,
      reviewMode: true,
      subject: { select: { code: true, name: true } },
    },
  });
  if (!exam) return null;
  await finalizeExpiredAttempts(db, { examId }, now);
  await ensureResults(db, { examId });

  const attempts = await db.attempt.findMany({
    where: { examId },
    orderBy: [{ student: { name: "asc" } }, { attemptNo: "asc" }],
    take: 2000,
    select: {
      id: true,
      attemptNo: true,
      status: true,
      submitReason: true,
      startedAt: true,
      submittedAt: true,
      pausedMs: true,
      flagCount: true,
      student: { select: { id: true, name: true, email: true } },
      result: { select: RESULT_SELECT },
      _count: { select: { answers: { where: { gradingStatus: "PENDING_MANUAL" } } } },
    },
  });

  const rows = attempts.map((a) => ({
    id: a.id,
    attemptNo: a.attemptNo,
    status: a.status,
    submitReason: a.submitReason,
    startedAt: a.startedAt,
    pausedMs: a.pausedMs,
    submittedAt: a.submittedAt,
    flagCount: a.flagCount,
    student: a.student,
    pendingAnswers: a._count.answers,
    result: a.result ? resultView(a.result, a.submitReason, exam) : null,
  }));

  // Class figures use each student's best fully marked attempt. A student whose attempts all
  // still wait for the teacher is counted as waiting, not as 0%.
  const finished = new Set<string>();
  const best = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    if (!row.result) continue;
    finished.add(row.student.id);
    if (row.result.status !== "FINAL") continue;
    const current = best.get(row.student.id);
    if (!current?.result || Number(row.result.percentage) > Number(current.result.percentage)) {
      best.set(row.student.id, row);
    }
  }
  const bestRows = [...best.values()];
  const average =
    bestRows.length === 0
      ? null
      : bestRows.reduce((sum, r) => sum + Number(r.result!.percentage), 0) / bestRows.length;

  return {
    exam: {
      ...exam,
      totalMarks: decimalString(exam.totalMarks),
      passMarks: decimalString(exam.passMarks),
    },
    phase: examPhase(exam, now),
    release: {
      released: isResultReleased(exam, now),
      canRelease: exam.status !== "DRAFT" && canReleaseResults(exam, now),
      canWithdraw: canWithdrawResults(exam, now),
      automaticAt: automaticReleaseAt(exam, now),
    },
    rows,
    summary: {
      attempts: rows.length,
      inProgress: rows.filter((r) => r.status === "IN_PROGRESS").length,
      studentsFinished: finished.size,
      waitingForMarking: finished.size - bestRows.length,
      averagePercent: average === null ? null : Math.round(average * 10) / 10,
      passRate:
        bestRows.length === 0
          ? null
          : Math.round((bestRows.filter((r) => r.result!.passed).length / bestRows.length) * 1000) /
            10,
      pendingAnswers: rows.reduce((n, r) => n + r.pendingAnswers, 0),
      flaggedAttempts: rows.filter((r) => r.flagCount > 0).length,
    },
  };
}

export type ExamResults = NonNullable<Awaited<ReturnType<typeof getExamResults>>>;

/** Full review of one attempt for the exam's teacher: answer key, time spent, integrity events. */
export async function getAttemptReviewForTeacher(
  user: CurrentUser,
  examId: string,
  attemptId: string,
  now: Date,
) {
  const exists = await db.attempt.findFirst({
    where: { id: attemptId, exam: readableExamWhere(user, examId) },
    select: { id: true, status: true },
  });
  if (!exists) return null;
  if (exists.status === "IN_PROGRESS") await finalizeExpiredAttempts(db, { examId }, now);
  await ensureResults(db, { examId });

  const attempt = await db.attempt.findUniqueOrThrow({
    where: { id: attemptId },
    select: {
      id: true,
      attemptNo: true,
      status: true,
      submitReason: true,
      startedAt: true,
      submittedAt: true,
      deadlineAt: true,
      flagCount: true,
      resumeMs: true,
      pausedMs: true,
      userAgent: true,
      student: { select: { id: true, name: true, email: true } },
      exam: {
        select: {
          id: true,
          title: true,
          passMarks: true,
          kind: true,
          closeOnLeave: true,
          failOnLeave: true,
          status: true,
          endsAt: true,
        },
      },
      result: { select: RESULT_SELECT },
      proctorEvents: {
        orderBy: { receivedAt: "asc" },
        take: 200,
        select: {
          id: true,
          type: true,
          leaveId: true,
          counted: true,
          photo: true,
          occurredAt: true,
          awayMs: true,
          questionPosition: true,
        },
      },
      answers: {
        orderBy: { position: "asc" },
        select: {
          id: true,
          position: true,
          optionOrder: true,
          response: true,
          flagged: true,
          timeSpentMs: true,
          gradingStatus: true,
          awardedMarks: true,
          feedback: true,
          ...AI_SELECT,
          gradedAt: true,
          gradedBy: { select: { name: true } },
          photos: { orderBy: { createdAt: "asc" }, select: PHOTO_SELECT },
          examQuestion: { select: { marks: true, snapshot: true } },
        },
      },
    },
  });

  return {
    attempt: {
      id: attempt.id,
      attemptNo: attempt.attemptNo,
      status: attempt.status,
      submitReason: attempt.submitReason,
      startedAt: attempt.startedAt,
      submittedAt: attempt.submittedAt,
      deadlineAt: attempt.deadlineAt,
      flagCount: attempt.flagCount,
      pausedMs: attempt.pausedMs,
      /** Reopened, and the student has not continued yet. */
      waiting: attempt.status === "IN_PROGRESS" && attempt.resumeMs !== null,
      userAgent: attempt.userAgent,
    },
    /** Only for an exam closed because the student left it. */
    reopen:
      attempt.submitReason === "VIOLATION" && attempt.submittedAt
        ? {
            check: canReopenAttempt(attempt, now),
            timeLeftMs: timeLeftAtClose(attempt.deadlineAt, attempt.submittedAt),
          }
        : null,
    student: attempt.student,
    exam: {
      id: attempt.exam.id,
      title: attempt.exam.title,
      passMarks: decimalString(attempt.exam.passMarks),
      closeOnLeave: attempt.exam.closeOnLeave,
      failOnLeave: attempt.exam.failOnLeave,
    },
    result: attempt.result ? resultView(attempt.result, attempt.submitReason, attempt.exam) : null,
    log: leaveLog(attempt.proctorEvents),
    items: attempt.answers.map((a) => {
      const snapshot = parseQuestionSnapshot(a.examQuestion.snapshot);
      const waiting = attempt.status !== "IN_PROGRESS" && a.gradingStatus === "PENDING_MANUAL";
      return {
        ...toReviewItem(
          snapshot,
          { ...a, awardedMarks: a.awardedMarks === null ? null : decimalString(a.awardedMarks) },
          decimalString(a.examQuestion.marks),
          { answerKey: true },
        ),
        gradingStatus: a.gradingStatus,
        flagged: a.flagged,
        timeSpentMs: a.timeSpentMs,
        gradedAt: a.gradedAt,
        gradedBy: a.gradedBy?.name ?? null,
        ai: aiView(
          a,
          waiting,
          {
            examKind: attempt.exam.kind,
            questionType: snapshot.type,
            modelAnswer: snapshot.explanation,
          },
          now,
        ),
      };
    }),
  };
}

export type TeacherAttemptReview = NonNullable<
  Awaited<ReturnType<typeof getAttemptReviewForTeacher>>
>;

/** Essays (and anything else) waiting for the teacher, oldest submission first. */
export async function getGradingQueue(
  user: CurrentUser,
  examId: string | null,
  now: Date,
  take = 20,
) {
  const where = {
    gradingStatus: "PENDING_MANUAL" as const,
    attempt: {
      status: { not: "IN_PROGRESS" as const },
      exam: { createdById: user.role === "TEACHER" ? user.id : "__nobody__" },
    },
  };
  const [byExam, total, items] = await Promise.all([
    db.exam.findMany({
      where: {
        createdById: user.role === "TEACHER" ? user.id : "__nobody__",
        attempts: { some: { answers: { some: { gradingStatus: "PENDING_MANUAL" } } } },
      },
      orderBy: { endsAt: "desc" },
      select: { id: true, title: true },
    }),
    db.answer.count({
      where: examId ? { ...where, attempt: { ...where.attempt, examId } } : where,
    }),
    db.answer.findMany({
      where: examId ? { ...where, attempt: { ...where.attempt, examId } } : where,
      orderBy: [{ attempt: { submittedAt: "asc" } }, { position: "asc" }],
      take,
      select: {
        id: true,
        position: true,
        response: true,
        feedback: true,
        ...AI_SELECT,
        attempt: {
          select: {
            id: true,
            attemptNo: true,
            submittedAt: true,
            student: { select: { name: true, email: true } },
            exam: { select: { id: true, title: true, kind: true } },
          },
        },
        examQuestion: { select: { marks: true, snapshot: true } },
        photos: { orderBy: { createdAt: "asc" }, select: PHOTO_SELECT },
      },
    }),
  ]);
  const counts = await Promise.all(
    byExam.map((e) =>
      db.answer.count({ where: { ...where, attempt: { ...where.attempt, examId: e.id } } }),
    ),
  );

  return {
    total,
    exams: byExam.map((e, i) => ({ ...e, pending: counts[i] ?? 0 })),
    items: items.map((a) => {
      const snapshot = parseQuestionSnapshot(a.examQuestion.snapshot);
      const response = parseStoredResponse(a.response);
      return {
        answerId: a.id,
        position: a.position,
        attempt: a.attempt,
        question: {
          type: snapshot.type,
          stem: snapshot.stem,
          image: toQuestionImageView(snapshot.image),
          /** Teachers write the marking guidance in the explanation field. */
          guidance: snapshot.explanation,
          marks: decimalString(a.examQuestion.marks),
        },
        responseText:
          response?.kind === "text"
            ? response.text
            : response?.kind === "number"
              ? response.value
              : null,
        photos: a.photos.map(toAnswerPhotoView),
        feedback: a.feedback,
        ai: aiView(
          a,
          true,
          {
            examKind: a.attempt.exam.kind,
            questionType: snapshot.type,
            modelAnswer: snapshot.explanation,
          },
          now,
        ),
      };
    }),
  };
}

export type GradingQueue = Awaited<ReturnType<typeof getGradingQueue>>;

/** Count for the teacher dashboard and navigation. */
export async function countPendingGrading(user: CurrentUser): Promise<number> {
  return db.answer.count({
    where: {
      gradingStatus: "PENDING_MANUAL",
      attempt: {
        status: { not: "IN_PROGRESS" },
        exam: { createdById: user.role === "TEACHER" ? user.id : "__nobody__" },
      },
    },
  });
}
