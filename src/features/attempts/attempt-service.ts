import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { SubmitReason } from "@/generated/prisma/enums";
import { gradeAttemptSafely } from "@/features/grading/grading-service";
import { closesExam } from "@/lib/domain/leave";
import { SAVE_GRACE_MS, acceptsWrites, computeDeadline, isPastGrace } from "@/lib/domain/timing";
import { assignedToStudentWhere } from "@/lib/exams/access";
import { buildAttemptLayout, type LayoutQuestion } from "@/lib/exams/attempt-layout";
import {
  MAX_PROCTOR_EVENTS_PER_ATTEMPT,
  canReopenAttempt,
  canStartAttempt,
  type ProctorBatch,
  type SaveBatch,
} from "@/lib/exams/attempt-rules";
import { displayOrder, responseFromKeys, responseToKeys } from "@/lib/exams/option-keys";
import { examPhase } from "@/lib/exams/phase";
import {
  isAnswered,
  parseStoredResponse,
  type StoredResponse,
  validateResponse,
} from "@/lib/exams/responses";
import { parseQuestionSnapshot } from "@/lib/exams/snapshot";
import { toStudentQuestion, type StudentQuestion } from "@/lib/exams/student-view";
import { decimalString } from "@/lib/questions/persist";
import { lockAttempt, pausedUntil, startClock, type LockedAttempt } from "./locks";

/**
 * Attempt lifecycle. The Prisma client is passed in so the same logic serves Server Actions,
 * Route Handlers, the seed and (later) the cron job. Every state change on an attempt takes a
 * row lock (SELECT … FOR UPDATE) so an autosave and a submission can never interleave.
 */

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

export type FinalizeOutcome = { status: "SUBMITTED" | "EXPIRED"; alreadyFinal: boolean } | null;

/** Closes an attempt exactly once. TIMEOUT/SYSTEM count as submitted at the deadline. */
async function finalizeLocked(
  tx: Tx,
  attempt: LockedAttempt,
  reason: SubmitReason,
  now: Date,
): Promise<FinalizeOutcome> {
  if (attempt.status !== "IN_PROGRESS") {
    return { status: attempt.status === "SUBMITTED" ? "SUBMITTED" : "EXPIRED", alreadyFinal: true };
  }
  const early = reason === "STUDENT" || reason === "VIOLATION";
  const status = early ? "SUBMITTED" : "EXPIRED";
  const submittedAt = early ? now : new Date(Math.min(now.getTime(), attempt.deadlineAt.getTime()));
  await tx.attempt.update({
    where: { id: attempt.id },
    data: {
      status,
      submitReason: reason,
      submittedAt,
      activeLock: null,
      resumeMs: null,
      pausedAt: null,
      // Reopened, but the student never continued.
      pausedMs: pausedUntil(attempt, submittedAt),
    },
  });
  if (reason === "VIOLATION") {
    // Just after the leave that caused it, so the log reads in order.
    const at = new Date(now.getTime() + 1);
    await tx.proctorEvent.create({
      data: { attemptId: attempt.id, type: "EXAM_CLOSED", occurredAt: at, receivedAt: at },
    });
  }
  return { status, alreadyFinal: false };
}

/** Closes the attempt, then grades it (grading cannot undo or block the close). */
export async function finalizeAttempt(
  db: Db,
  attemptId: string,
  reason: SubmitReason,
  now: Date,
): Promise<FinalizeOutcome> {
  const outcome = await db.$transaction(async (tx) => {
    const attempt = await lockAttempt(tx, attemptId);
    return attempt ? finalizeLocked(tx, attempt, reason, now) : null;
  });
  if (outcome && !outcome.alreadyFinal) await gradeAttemptSafely(db, attemptId);
  return outcome;
}

/** Lazy finalisation: closes every attempt whose time is definitely up. */
export async function finalizeExpiredAttempts(
  db: Db,
  where: { examId?: string; studentId?: string },
  now: Date,
): Promise<number> {
  const expired = await db.attempt.findMany({
    where: {
      ...where,
      status: "IN_PROGRESS",
      deadlineAt: { lt: new Date(now.getTime() - SAVE_GRACE_MS) },
    },
    select: { id: true },
  });
  for (const { id } of expired) await finalizeAttempt(db, id, "TIMEOUT", now);
  return expired.length;
}

// ─────────────────────────────── Start ───────────────────────────────

export type StartOutcome =
  { ok: true; attemptId: string; resumed: boolean } | { ok: false; message: string };

const CHANGED = "This exam has just changed. Please try again.";

export async function startAttempt(
  db: Db,
  input: { examId: string; studentId: string; now: Date; seed: number; userAgent: string | null },
): Promise<StartOutcome> {
  const { examId, studentId, now } = input;
  await finalizeExpiredAttempts(db, { examId, studentId }, now);

  const exam = await db.exam.findFirst({
    where: { id: examId, status: "PUBLISHED", ...assignedToStudentWhere(studentId) },
    select: {
      id: true,
      status: true,
      startsAt: true,
      endsAt: true,
      durationMinutes: true,
      maxAttempts: true,
      publishedAt: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      rules: { select: { id: true, position: true, count: true } },
      questions: { select: { id: true, ruleId: true, position: true, snapshot: true } },
    },
  });
  if (!exam) return { ok: false, message: "This exam is not available to you." };

  const [active, attemptsUsed, closedForLeaving] = await Promise.all([
    db.attempt.findFirst({
      where: { examId, studentId, status: "IN_PROGRESS" },
      select: { id: true, resumeMs: true },
    }),
    db.attempt.count({ where: { examId, studentId } }),
    db.attempt.count({ where: { examId, studentId, submitReason: "VIOLATION" } }),
  ]);
  if (active) {
    if (active.resumeMs !== null) {
      await db.$transaction(async (tx) => {
        const attempt = await lockAttempt(tx, active.id);
        if (attempt) await startClock(tx, attempt, now);
      });
    }
    return { ok: true, attemptId: active.id, resumed: true };
  }

  const check = canStartAttempt({
    phase: examPhase(exam, now),
    attemptsUsed,
    maxAttempts: exam.maxAttempts,
    hasActiveAttempt: false,
    closedForLeaving: closedForLeaving > 0,
  });
  if (!check.ok) return { ok: false, message: check.message };

  const toLayout = (q: (typeof exam.questions)[number]): LayoutQuestion & { position: number } => {
    const snapshot = parseQuestionSnapshot(q.snapshot);
    return {
      examQuestionId: q.id,
      type: snapshot.type,
      optionIds: snapshot.options.map((o) => o.id),
      position: q.position,
    };
  };
  // The questions are read separately from the status: an unpublish may have emptied them.
  const emptied =
    exam.questions.length === 0 ||
    exam.rules.some((r) => exam.questions.filter((q) => q.ruleId === r.id).length < r.count);
  if (emptied) return { ok: false, message: CHANGED };

  const layout = buildAttemptLayout({
    fixed: exam.questions.filter((q) => q.ruleId === null).map(toLayout),
    rules: exam.rules.map((r) => ({
      id: r.id,
      position: r.position,
      count: r.count,
      pool: exam.questions
        .filter((q) => q.ruleId === r.id)
        .sort((a, b) => a.position - b.position)
        .map(toLayout),
    })),
    shuffleQuestions: exam.shuffleQuestions,
    shuffleOptions: exam.shuffleOptions,
    seed: input.seed,
  });

  try {
    const attempt = await db.$transaction(async (tx) => {
      // Holds off unpublish until the attempt exists; refuses if it already happened.
      await tx.$queryRaw`SELECT id FROM "Exam" WHERE id = ${examId} FOR SHARE`;
      const current = await tx.exam.findUnique({
        where: { id: examId },
        select: { status: true, publishedAt: true, endsAt: true },
      });
      if (
        current?.status !== "PUBLISHED" ||
        current.publishedAt?.getTime() !== exam.publishedAt?.getTime()
      ) {
        return null;
      }
      const created = await tx.attempt.create({
        data: {
          examId,
          studentId,
          attemptNo: attemptsUsed + 1,
          seed: input.seed,
          startedAt: now,
          deadlineAt: computeDeadline(now, exam.durationMinutes, current.endsAt),
          lastSeenAt: now,
          userAgent: input.userAgent,
        },
        select: { id: true },
      });
      await tx.answer.createMany({
        data: layout.map((item) => ({
          attemptId: created.id,
          examQuestionId: item.examQuestionId,
          position: item.position,
          optionOrder: item.optionOrder,
        })),
      });
      return created;
    });
    if (!attempt) return { ok: false, message: CHANGED };
    return { ok: true, attemptId: attempt.id, resumed: false };
  } catch (error) {
    // Two "Start" clicks at once: the unique (examId, studentId, activeLock) index lets only one
    // through; the other simply resumes it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await db.attempt.findFirst({
        where: { examId, studentId, status: "IN_PROGRESS" },
        select: { id: true },
      });
      if (existing) return { ok: true, attemptId: existing.id, resumed: true };
      return { ok: false, message: "Please try again." };
    }
    throw error;
  }
}

// ─────────────────────────────── Read ───────────────────────────────

export type AttemptView = {
  id: string;
  status: "IN_PROGRESS" | "SUBMITTED" | "EXPIRED";
  examId: string;
  examTitle: string;
  requireFullscreen: boolean;
  closeOnLeave: boolean;
  failOnLeave: boolean;
  leaveCount: number;
  /** Reopened by the teacher: the clock starts when the student continues from the exam page. */
  waiting: boolean;
  startedAt: Date;
  deadlineAt: Date;
  flagCount: number;
  questions: StudentQuestion[];
};

/** Loads a student's own attempt (finalising it first if its time is up). */
export async function getAttemptForStudent(
  db: Db,
  attemptId: string,
  studentId: string,
  now: Date,
): Promise<AttemptView | null> {
  const head = await db.attempt.findFirst({
    where: { id: attemptId, studentId },
    select: { id: true, status: true, deadlineAt: true },
  });
  if (!head) return null;
  if (head.status === "IN_PROGRESS" && isPastGrace(head.deadlineAt, now)) {
    await finalizeAttempt(db, attemptId, "TIMEOUT", now);
  }

  const attempt = await db.attempt.findUniqueOrThrow({
    where: { id: attemptId },
    select: {
      id: true,
      status: true,
      startedAt: true,
      deadlineAt: true,
      flagCount: true,
      leaveCount: true,
      resumeMs: true,
      exam: {
        select: {
          id: true,
          title: true,
          requireFullscreen: true,
          closeOnLeave: true,
          failOnLeave: true,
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
          revision: true,
          timeSpentMs: true,
          examQuestion: { select: { marks: true, snapshot: true } },
          photos: {
            orderBy: { createdAt: "asc" },
            select: { id: true, width: true, height: true },
          },
        },
      },
    },
  });

  return {
    id: attempt.id,
    status: attempt.status,
    examId: attempt.exam.id,
    examTitle: attempt.exam.title,
    requireFullscreen: attempt.exam.requireFullscreen,
    closeOnLeave: attempt.exam.closeOnLeave,
    failOnLeave: attempt.exam.failOnLeave,
    leaveCount: attempt.leaveCount,
    waiting: attempt.status === "IN_PROGRESS" && attempt.resumeMs !== null,
    startedAt: attempt.startedAt,
    deadlineAt: attempt.deadlineAt,
    flagCount: attempt.flagCount,
    questions:
      attempt.status === "IN_PROGRESS"
        ? attempt.answers.map((a) =>
            toStudentQuestion(
              parseQuestionSnapshot(a.examQuestion.snapshot),
              a,
              decimalString(a.examQuestion.marks),
            ),
          )
        : [],
  };
}

// ─────────────────────────────── Save ───────────────────────────────

export type SaveOutcome =
  | {
      status: "OK";
      deadlineAt: Date;
      saved: Array<{ answerId: string; revision: number }>;
      rejected: Array<{ answerId: string; error: string }>;
      conflicts: SaveConflict[];
    }
  | { status: "CLOSED" | "NOT_FOUND" };

/**
 * Applies a batch of autosaves. A save only wins if its revision is newer than the stored one,
 * so a slow, older request can never overwrite a newer answer. Time spent is cumulative and
 * capped at the real elapsed time, so it cannot be inflated by the client.
 */
export type SaveConflict = {
  answerId: string;
  revision: number;
  response: StoredResponse | null;
  flagged: boolean;
};

/** Same content for the student: option order does not matter and blank equals no answer. */
function sameAnswer(stored: StoredResponse | null, sent: unknown): boolean {
  const canonical = (value: unknown) => {
    const r = parseStoredResponse(value);
    if (!r || !isAnswered(r)) return "";
    if (r.kind === "choice") return [...r.optionIds].sort().join(",");
    return r.kind === "text" ? r.text : r.value.trim();
  };
  return canonical(stored) === canonical(sent);
}

export async function saveAnswers(
  db: Db,
  input: { attemptId: string; studentId: string; batch: SaveBatch; now: Date },
): Promise<SaveOutcome> {
  const { attemptId, studentId, batch, now } = input;
  let closedNow = false;
  const outcome = await db.$transaction(
    async (tx) => {
      const locked = await lockAttempt(tx, attemptId);
      if (!locked || locked.studentId !== studentId) return { status: "NOT_FOUND" as const };
      const attempt = await startClock(tx, locked, now);
      if (attempt.status !== "IN_PROGRESS") return { status: "CLOSED" as const };
      if (!acceptsWrites(attempt.deadlineAt, now)) {
        closedNow = !(await finalizeLocked(tx, attempt, "TIMEOUT", now))?.alreadyFinal;
        return { status: "CLOSED" as const };
      }

      const ids = batch.answers.map((a) => a.answerId);
      const rows = await tx.answer.findMany({
        where: { attemptId, id: { in: ids } },
        select: {
          id: true,
          revision: true,
          timeSpentMs: true,
          optionOrder: true,
          response: true,
          flagged: true,
          examQuestion: { select: { snapshot: true } },
        },
      });
      const byId = new Map(rows.map((r) => [r.id, r]));
      const elapsed = Math.max(0, now.getTime() - attempt.startedAt.getTime());
      const saved: Array<{ answerId: string; revision: number }> = [];
      const rejected: Array<{ answerId: string; error: string }> = [];
      const conflicts: SaveConflict[] = [];

      for (const item of batch.answers) {
        const row = byId.get(item.answerId);
        if (!row) {
          rejected.push({ answerId: item.answerId, error: "Unknown question." });
          continue;
        }
        const timeSpentMs = Math.max(row.timeSpentMs, Math.min(item.timeSpentMs, elapsed));
        if (item.revision <= row.revision) {
          // Stale or time-only update: keep the stored answer, refresh the time spent.
          if (timeSpentMs !== row.timeSpentMs) {
            await tx.answer.update({ where: { id: row.id }, data: { timeSpentMs } });
          }
          const order = displayOrder(
            row.optionOrder,
            parseQuestionSnapshot(row.examQuestion.snapshot).options.map((o) => o.id),
          );
          const stored = responseToKeys(parseStoredResponse(row.response), order);
          if (sameAnswer(stored, item.response) && row.flagged === item.flagged) {
            saved.push({ answerId: row.id, revision: row.revision });
          } else {
            // Another tab or device wrote first: hand back what is stored.
            conflicts.push({
              answerId: row.id,
              revision: row.revision,
              response: stored,
              flagged: row.flagged,
            });
          }
          continue;
        }
        const snapshot = parseQuestionSnapshot(row.examQuestion.snapshot);
        const optionIds = snapshot.options.map((o) => o.id);
        // The browser speaks in per-attempt keys ("k0", "k1", …); translate back to real ids.
        const raw = responseFromKeys(item.response, displayOrder(row.optionOrder, optionIds));
        const check = validateResponse({ type: snapshot.type, optionIds }, raw);
        if (!check.ok) {
          rejected.push({ answerId: row.id, error: check.error });
          continue;
        }
        await tx.answer.update({
          where: { id: row.id },
          data: {
            response: check.value === null ? Prisma.DbNull : check.value,
            flagged: item.flagged,
            revision: item.revision,
            answeredAt: check.value === null ? null : now,
            timeSpentMs,
          },
        });
        saved.push({ answerId: row.id, revision: item.revision });
      }
      await tx.attempt.update({ where: { id: attemptId }, data: { lastSeenAt: now } });
      return {
        status: "OK" as const,
        deadlineAt: attempt.deadlineAt,
        saved,
        rejected,
        conflicts,
      };
    },
    { timeout: 15_000, maxWait: 10_000 },
  );
  if (closedNow) await gradeAttemptSafely(db, attemptId);
  return outcome;
}

// ─────────────────────────────── Proctoring ───────────────────────────────

export type LeaveOutcome = { leaveCount: number; closed: boolean } | null;

/**
 * Records that the student left the exam. Signals with the same `leaveId` are one leave, and
 * sending one again (a retry, or its length once the student is back) never counts twice. In an
 * exam with `closeOnLeave` the second leave closes the attempt here, whatever the browser does.
 * null = the attempt was not in progress.
 */
export async function recordProctorEvents(
  db: Db,
  input: { attemptId: string; studentId: string; batch: ProctorBatch; now: Date },
): Promise<LeaveOutcome> {
  const { attemptId, studentId, batch, now } = input;
  const outcome = await db.$transaction(async (tx) => {
    const locked = await lockAttempt(tx, attemptId);
    if (!locked || locked.studentId !== studentId || locked.status !== "IN_PROGRESS") return null;
    const attempt = await startClock(tx, locked, now);
    // Time is up: whoever looks next closes it as such.
    if (!acceptsWrites(attempt.deadlineAt, now)) return null;
    const { leaveCount: before, exam } = await tx.attempt.findUniqueOrThrow({
      where: { id: attemptId },
      select: { leaveCount: true, exam: { select: { closeOnLeave: true } } },
    });
    const known = await tx.proctorEvent.findMany({
      where: { attemptId },
      select: { id: true, type: true, leaveId: true, counted: true, awayMs: true },
    });
    // The browser's clock may be wrong; how far is known from when it sent this.
    const skew = batch.sentAt ? now.getTime() - Date.parse(batch.sentAt) : 0;
    const serverTime = (iso: string) =>
      new Date(
        Math.min(now.getTime(), Math.max(attempt.startedAt.getTime(), Date.parse(iso) + skew)),
      );
    let flags = 0;
    let leaveCount = before;
    for (const e of batch.events) {
      const sameLeave = known.filter((k) => k.leaveId === e.leaveId);
      const same = sameLeave.find((k) => k.type === e.type);
      if (same) {
        if ((e.awayMs ?? 0) > (same.awayMs ?? 0)) {
          await tx.proctorEvent.update({ where: { id: same.id }, data: { awayMs: e.awayMs } });
        }
        continue;
      }
      const counted = exam.closeOnLeave && !e.photo;
      if (counted && !sameLeave.some((k) => k.counted)) leaveCount += 1;
      if (sameLeave.length === 0) flags += 1;
      const row = {
        type: e.type,
        leaveId: e.leaveId,
        counted,
        photo: e.photo ?? false,
        awayMs: e.awayMs ?? null,
      };
      if (known.length < MAX_PROCTOR_EVENTS_PER_ATTEMPT) {
        const created = await tx.proctorEvent.create({
          data: {
            ...row,
            attemptId,
            occurredAt: serverTime(e.occurredAt),
            receivedAt: now,
            questionPosition: e.questionPosition ?? null,
          },
          select: { id: true },
        });
        known.push({ ...row, id: created.id });
      }
    }
    await tx.attempt.update({
      where: { id: attemptId },
      data: { flagCount: { increment: flags }, leaveCount },
    });
    const closed = exam.closeOnLeave && closesExam(leaveCount);
    if (closed) await finalizeLocked(tx, attempt, "VIOLATION", now);
    return { leaveCount, closed };
  });
  if (outcome?.closed) await gradeAttemptSafely(db, attemptId);
  return outcome;
}

// ─────────────────────────────── Reopen ───────────────────────────────

/** Nobody can do anything useful with a few seconds. */
const MIN_RESUME_MS = 60_000;

export type ReopenOutcome =
  { ok: true; examId: string; resumeMs: number } | { ok: false; error: string };

/**
 * Reopens an attempt that was closed because the student left the exam, for the exam's teacher.
 * Answers and photos stay. The student gets the time that was left when it was closed, from the
 * moment they continue, and a new warning. Marks are removed: the answers can change again.
 */
export async function reopenAttempt(
  db: Db,
  input: { attemptId: string; teacherId: string; now: Date },
): Promise<ReopenOutcome> {
  const { attemptId, teacherId, now } = input;
  return db.$transaction(async (tx) => {
    const own = await tx.attempt.findFirst({
      where: { id: attemptId, exam: { createdById: teacherId } },
      select: { id: true },
    });
    const attempt = own ? await lockAttempt(tx, attemptId) : null;
    if (!attempt) return { ok: false, error: "This attempt does not exist or is not yours." };
    const { exam, submitReason, submittedAt } = await tx.attempt.findUniqueOrThrow({
      where: { id: attemptId },
      select: {
        submitReason: true,
        submittedAt: true,
        exam: { select: { status: true, endsAt: true } },
      },
    });
    const check = canReopenAttempt({ submitReason, exam }, now);
    if (!check.ok || !submittedAt) {
      return { ok: false, error: check.ok ? "This attempt is still open." : check.message };
    }

    const resumeMs = timeLeftAtClose(attempt.deadlineAt, submittedAt);
    await tx.result.deleteMany({ where: { attemptId } });
    await tx.answer.updateMany({
      where: { attemptId },
      data: {
        gradingStatus: "UNGRADED",
        awardedMarks: null,
        feedback: null,
        gradedById: null,
        gradedAt: null,
        aiMarks: null,
        aiReason: null,
        aiFlag: null,
        aiAttempts: 0,
        aiStartedAt: null,
      },
    });
    await tx.attempt.update({
      where: { id: attemptId },
      data: {
        status: "IN_PROGRESS",
        activeLock: true,
        submitReason: null,
        submittedAt: null,
        leaveCount: 0,
        resumeMs,
        pausedAt: submittedAt,
        deadlineAt: new Date(Math.max(exam.endsAt.getTime(), now.getTime() + resumeMs)),
      },
    });
    await tx.proctorEvent.create({
      data: { attemptId, type: "EXAM_REOPENED", occurredAt: now, receivedAt: now },
    });
    return { ok: true, examId: attempt.examId, resumeMs };
  });
}

/** What the student gets back after reopening. */
export function timeLeftAtClose(deadlineAt: Date, submittedAt: Date): number {
  return Math.max(MIN_RESUME_MS, deadlineAt.getTime() - submittedAt.getTime());
}

// ─────────────────────────────── Extension ───────────────────────────────

/**
 * Gives running attempts the time a later exam end allows. A deadline only ever moves later,
 * and attempts that are already over are not reopened.
 */
export async function extendRunningAttempts(
  tx: Prisma.TransactionClient,
  exam: { id: string; durationMinutes: number; endsAt: Date },
  now: Date,
): Promise<number> {
  const running = await tx.attempt.findMany({
    where: {
      examId: exam.id,
      status: "IN_PROGRESS",
      deadlineAt: { gte: new Date(now.getTime() - SAVE_GRACE_MS) },
    },
    select: { id: true, startedAt: true },
  });
  let extended = 0;
  for (const a of running) {
    const deadlineAt = computeDeadline(a.startedAt, exam.durationMinutes, exam.endsAt);
    const { count } = await tx.attempt.updateMany({
      where: { id: a.id, status: "IN_PROGRESS", deadlineAt: { lt: deadlineAt } },
      data: { deadlineAt },
    });
    extended += count;
  }
  return extended;
}
