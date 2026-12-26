import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { lockAttempt } from "@/features/attempts/locks";
import {
  AI_CLAIM_MS,
  AI_MAX_ATTEMPTS,
  isAiMarkable,
  type AiVerdict,
} from "@/lib/domain/ai-marking";
import { centsToMarks, marksToCents } from "@/lib/domain/marks";
import { parseStoredResponse } from "@/lib/exams/responses";
import { parseQuestionSnapshot } from "@/lib/exams/snapshot";
import { gradeLocked } from "./grading-service";

/**
 * Marks waiting written answers with the AI model. The model is called outside any
 * transaction; its verdict is stored under the attempt's row lock, and only if the answer is
 * still waiting, so a teacher's mark always wins. Whatever goes wrong, the answer stays in the
 * teacher's queue with a flag: it is never given 0 by default.
 */

export type AiMarkInput = {
  question: string;
  modelAnswer: string;
  maxMarks: string;
  maxCents: number;
  typed: string | null;
  questionImage: Uint8Array | null;
  photos: Uint8Array[];
};

export type AiMarker = (input: AiMarkInput) => Promise<AiVerdict>;

export type AiScope = { attemptId?: string; examId?: string; answerId?: string };

const CONCURRENCY = 5;

/** Waiting answers that no other run is working on right now. */
function waitingWhere(scope: AiScope, now: Date): Prisma.AnswerWhereInput {
  return {
    ...(scope.answerId ? { id: scope.answerId } : {}),
    ...(scope.attemptId ? { attemptId: scope.attemptId } : {}),
    gradingStatus: "PENDING_MANUAL",
    aiAttempts: { lt: AI_MAX_ATTEMPTS },
    attempt: {
      status: { not: "IN_PROGRESS" },
      exam: { kind: "WRITTEN_MCQ", ...(scope.examId ? { id: scope.examId } : {}) },
    },
    AND: [
      { OR: [{ aiFlag: null }, { aiFlag: "FAILED" }] },
      {
        OR: [{ aiStartedAt: null }, { aiStartedAt: { lt: new Date(now.getTime() - AI_CLAIM_MS) } }],
      },
    ],
  };
}

export type AiRunSummary = {
  marked: number;
  flagged: number;
  /** Attempts whose last missing mark was given in this run. */
  completed: string[];
};

type Stored = { status: "flagged" } | { status: "marked"; completed: string | null };

export async function markWaitingAnswers(
  db: PrismaClient,
  marker: AiMarker,
  scope: AiScope,
  options: { limit: number; budgetMs: number; clock?: () => Date },
): Promise<AiRunSummary> {
  const clock = options.clock ?? (() => new Date());
  const started = clock();
  const queue = await db.answer.findMany({
    where: waitingWhere(scope, started),
    orderBy: [{ attempt: { submittedAt: "asc" } }, { position: "asc" }],
    take: options.limit,
    select: { id: true },
  });

  const summary: AiRunSummary = { marked: 0, flagged: 0, completed: [] };
  const worker = async () => {
    // Start nothing new once the time is used up: a later run takes the rest.
    while (clock().getTime() - started.getTime() < options.budgetMs) {
      const next = queue.shift();
      if (!next) return;
      try {
        const outcome = await markOne(db, marker, next.id, scope, clock);
        if (outcome?.status === "flagged") summary.flagged++;
        if (outcome?.status === "marked") {
          summary.marked++;
          if (outcome.completed) summary.completed.push(outcome.completed);
        }
      } catch (error) {
        console.error("[ai-grading] could not store a mark for answer", next.id, error);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return summary;
}

async function markOne(
  db: PrismaClient,
  marker: AiMarker,
  answerId: string,
  scope: AiScope,
  clock: () => Date,
): Promise<Stored | null> {
  // Claim it in one statement: two runs can never pay for the same answer.
  const claimedAt = clock();
  const claim = await db.answer.updateMany({
    where: { ...waitingWhere(scope, claimedAt), id: answerId },
    data: { aiStartedAt: claimedAt, aiAttempts: { increment: 1 } },
  });
  if (claim.count === 0) return null;

  let verdict: AiVerdict;
  try {
    verdict = await marker(await loadInput(db, answerId));
  } catch (error) {
    // Only the message: an API error object can carry the request, with the student's answer.
    console.error(
      "[ai-grading] failed for answer",
      answerId,
      error instanceof Error ? `${error.name}: ${error.message.slice(0, 300)}` : "unknown error",
    );
    verdict = { ok: false, flag: "FAILED", reason: null, suggestedCents: null };
  }
  return storeVerdict(db, answerId, claimedAt, verdict, clock());
}

async function loadInput(db: PrismaClient, answerId: string): Promise<AiMarkInput> {
  const answer = await db.answer.findUniqueOrThrow({
    where: { id: answerId },
    select: {
      response: true,
      photos: { orderBy: { createdAt: "asc" }, select: { data: true } },
      attempt: { select: { exam: { select: { kind: true } } } },
      examQuestion: {
        select: { marks: true, snapshot: true, image: { select: { data: true } } },
      },
    },
  });
  const snapshot = parseQuestionSnapshot(answer.examQuestion.snapshot);
  const modelAnswer = snapshot.explanation;
  if (
    modelAnswer === null ||
    !isAiMarkable({
      examKind: answer.attempt.exam.kind,
      questionType: snapshot.type,
      modelAnswer,
    })
  ) {
    throw new Error("This question has no model answer.");
  }
  const response = parseStoredResponse(answer.response);
  const maxCents = marksToCents(answer.examQuestion.marks);
  return {
    question: snapshot.stem,
    modelAnswer,
    maxMarks: centsToMarks(maxCents),
    maxCents,
    typed: response?.kind === "text" ? response.text : null,
    questionImage: answer.examQuestion.image?.data ?? null,
    photos: answer.photos.map((p) => p.data),
  };
}

async function storeVerdict(
  db: PrismaClient,
  answerId: string,
  claimedAt: Date,
  verdict: AiVerdict,
  now: Date,
): Promise<Stored | null> {
  return db.$transaction(
    async (tx) => {
      const { attemptId } = await tx.answer.findUniqueOrThrow({
        where: { id: answerId },
        select: { attemptId: true },
      });
      await lockAttempt(tx, attemptId);
      // Still waiting, and still our run: otherwise the teacher (or a newer run) has decided.
      const stored = await tx.answer.updateMany({
        where: { id: answerId, gradingStatus: "PENDING_MANUAL", aiStartedAt: claimedAt },
        data: verdict.ok
          ? {
              gradingStatus: "AI",
              awardedMarks: centsToMarks(verdict.cents),
              gradedAt: now,
              aiMarks: centsToMarks(verdict.cents),
              aiReason: verdict.reason,
              aiFlag: null,
            }
          : {
              aiFlag: verdict.flag,
              aiReason: verdict.reason,
              aiMarks:
                verdict.suggestedCents === null ? null : centsToMarks(verdict.suggestedCents),
            },
      });
      if (stored.count === 0) return null;
      if (!verdict.ok) return { status: "flagged" };
      const result = await gradeLocked(tx, attemptId);
      await tx.auditLog.create({
        data: {
          action: "answer.ai_grade",
          entityType: "Answer",
          entityId: answerId,
          metadata: { attemptId, marks: centsToMarks(verdict.cents) },
        },
      });
      return { status: "marked", completed: result.status === "FINAL" ? attemptId : null };
    },
    { timeout: 20_000, maxWait: 10_000 },
  );
}
