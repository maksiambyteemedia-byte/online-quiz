import type { Prisma } from "@/generated/prisma/client";

export type LockedAttempt = {
  id: string;
  status: string;
  studentId: string;
  examId: string;
  deadlineAt: Date;
  startedAt: Date;
  /** Set while a reopened attempt waits for its student (see `startClock`). */
  resumeMs: number | null;
  pausedAt: Date | null;
  pausedMs: number;
};

/**
 * Takes the attempt's row lock for the rest of the transaction. Every state change on an
 * attempt (save, submit, finalise, grade) goes through this, so they never interleave.
 */
export async function lockAttempt(
  tx: Prisma.TransactionClient,
  attemptId: string,
): Promise<LockedAttempt | null> {
  const rows = await tx.$queryRaw<LockedAttempt[]>`
    SELECT id, status, "studentId", "examId", "deadlineAt", "startedAt",
      "resumeMs", "pausedAt", "pausedMs"
    FROM "Attempt" WHERE id = ${attemptId} FOR UPDATE`;
  return rows[0] ?? null;
}

/** `pausedMs` when a pause that is still going on ends at `end` (capped to the column's size). */
export function pausedUntil(attempt: LockedAttempt, end: Date): number {
  if (!attempt.pausedAt) return attempt.pausedMs;
  const pause = Math.max(0, end.getTime() - attempt.pausedAt.getTime());
  return Math.min(2 ** 31 - 1, attempt.pausedMs + pause);
}

/**
 * The clock of a reopened attempt starts with the first thing its student does: continuing it, or
 * any save. Needs the row lock; returns the attempt with the deadline that now applies.
 */
export async function startClock(
  tx: Prisma.TransactionClient,
  attempt: LockedAttempt,
  now: Date,
): Promise<LockedAttempt> {
  if (attempt.status !== "IN_PROGRESS" || attempt.resumeMs === null || !attempt.pausedAt) {
    return attempt;
  }
  const running = {
    deadlineAt: new Date(now.getTime() + attempt.resumeMs),
    pausedMs: pausedUntil(attempt, now),
    resumeMs: null,
    pausedAt: null,
  };
  await tx.attempt.update({ where: { id: attempt.id }, data: running });
  return { ...attempt, ...running };
}
