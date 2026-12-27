import "server-only";
import { after } from "next/server";
import {
  deliverNotificationEmails,
  notifyAnswersToMark,
  notifyResultMarked,
  notifyUnannouncedResults,
} from "@/features/notifications/notification-service";
import { db } from "@/lib/server/db";
import { getAiMarker } from "./ai-client";
import { markWaitingAnswers, type AiRunSummary, type AiScope } from "./ai-grading-service";

/** The AI marked the last missing answer; a student told before (then re-marked) hears "updated". */
export async function notifyCompleted(run: AiRunSummary, now: Date): Promise<string[]> {
  const ids: string[] = [];
  for (const attemptId of run.completed) {
    ids.push(
      ...(await notifyResultMarked(db, attemptId, now, { wasFinal: false, scoreChanged: true })),
    );
  }
  return ids;
}

/**
 * Finishes results after the response has been sent, so nobody waits: the AI marks waiting
 * written answers, then students whose result is complete are told. Safe to call often: answers
 * already marked, flagged or being marked are skipped, and nobody is told twice. Teacher pages and
 * the daily job do the same, which picks up whatever an earlier run did not reach.
 *
 * `submitted`: the attempt was closed just now, so its student is told even in an older exam, and
 * its teacher hears about answers left to mark.
 */
export function finishResultsAfterResponse(
  scope: AiScope,
  options: { submitted?: string } = {},
): void {
  after(async () => {
    const ids: string[] = [];
    const step = async (name: string, run: () => Promise<string[]>) => {
      try {
        ids.push(...(await run()));
      } catch (error) {
        console.error(`[results] ${name} failed`, error);
      }
    };
    // First what is complete without the AI (an MCQ exam), so it does not wait for the AI.
    await step("notices", async () =>
      options.submitted
        ? notifyResultMarked(db, options.submitted, new Date())
        : scope.examId || scope.attemptId
          ? notifyUnannouncedResults(db, scope, new Date())
          : [],
    );
    const marker = getAiMarker();
    if (marker) {
      await step("AI marking", async () =>
        notifyCompleted(
          await markWaitingAnswers(db, marker, scope, { limit: 100, budgetMs: 90_000 }),
          new Date(),
        ),
      );
    }
    // Last, so an answer the AI has just marked is not announced as waiting.
    const { submitted } = options;
    if (submitted) {
      await step("answers to mark", () =>
        notifyAnswersToMark(db, { attemptId: submitted }, new Date(), marker !== null),
      );
    }
    if (ids.length > 0) await deliverNotificationEmails(db, { ids });
  });
}
