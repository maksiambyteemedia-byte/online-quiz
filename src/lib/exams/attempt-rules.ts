import { z } from "zod";
import type { ExamPhase } from "./phase";

export type StartCheck =
  | { ok: true }
  | {
      ok: false;
      reason: "NOT_OPEN_YET" | "CLOSED" | "NO_ATTEMPTS_LEFT" | "IN_PROGRESS" | "LEFT_EXAM";
      message: string;
    };

/** Whether a student may start a new attempt now. (Assignment is checked by the query.) */
export function canStartAttempt(input: {
  phase: ExamPhase;
  attemptsUsed: number;
  maxAttempts: number;
  hasActiveAttempt: boolean;
  /** An attempt was closed because the student left the exam twice. */
  closedForLeaving: boolean;
}): StartCheck {
  if (input.hasActiveAttempt) {
    return {
      ok: false,
      reason: "IN_PROGRESS",
      message: "You already have an attempt in progress — resume it.",
    };
  }
  if (input.phase === "SCHEDULED" || input.phase === "DRAFT") {
    return { ok: false, reason: "NOT_OPEN_YET", message: "This exam has not opened yet." };
  }
  if (input.phase !== "OPEN")
    return { ok: false, reason: "CLOSED", message: "This exam has closed." };
  if (input.closedForLeaving) {
    return {
      ok: false,
      reason: "LEFT_EXAM",
      message: "Your exam was closed because you left it a second time. Talk to your teacher.",
    };
  }
  if (input.attemptsUsed >= input.maxAttempts) {
    return {
      ok: false,
      reason: "NO_ATTEMPTS_LEFT",
      message: "You have used all your attempts for this exam.",
    };
  }
  return { ok: true };
}

/** One autosave request: several answers, each with the client's monotonic revision. */
export const saveBatchSchema = z.object({
  answers: z
    .array(
      z.object({
        answerId: z.string().min(1).max(64),
        revision: z.number().int().min(0).max(1_000_000_000),
        response: z.unknown(),
        flagged: z.boolean(),
        /** Cumulative time on this question, as measured by the browser. */
        timeSpentMs: z
          .number()
          .int()
          .min(0)
          .max(24 * 60 * 60 * 1000),
      }),
    )
    .max(200),
});
export type SaveBatch = z.infer<typeof saveBatchSchema>;

export const proctorBatchSchema = z.object({
  events: z
    .array(
      z.object({
        type: z.enum(["TAB_HIDDEN", "WINDOW_BLUR", "FULLSCREEN_EXIT"]),
        occurredAt: z.iso.datetime(),
        awayMs: z
          .number()
          .int()
          .min(0)
          .max(24 * 60 * 60 * 1000)
          .optional(),
        questionPosition: z.number().int().min(0).max(1000).optional(),
        /** Shared by all signals of one departure. */
        leaveId: z.string().min(8).max(64),
        /** Away longer than allowed, but with the camera or file picker: recorded, not counted. */
        photo: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(50),
  /** The browser's clock when this was sent, to correct the times above. */
  sentAt: z.iso.datetime().optional().catch(undefined),
  /** Unsaved answers travel along, so closing the exam cannot lose them. Never a reason to refuse. */
  answers: saveBatchSchema.shape.answers.optional().catch(undefined),
});
export type ProctorBatch = z.infer<typeof proctorBatchSchema>;

/** Hard cap so a misbehaving client cannot flood the table. */
export const MAX_PROCTOR_EVENTS_PER_ATTEMPT = 500;

/** Only an exam closed for leaving can be reopened, and only while others can still take it. */
export function canReopenAttempt(
  attempt: { submitReason: string | null; exam: { status: string; endsAt: Date } },
  now: Date,
): { ok: true } | { ok: false; message: string } {
  if (attempt.submitReason !== "VIOLATION") {
    return {
      ok: false,
      message: "Only an exam closed because the student left it can be reopened.",
    };
  }
  if (attempt.exam.status !== "PUBLISHED" || attempt.exam.endsAt.getTime() <= now.getTime()) {
    return { ok: false, message: "The exam window is over, so this attempt cannot be reopened." };
  }
  return { ok: true };
}
