import "server-only";
import { after } from "next/server";
import { db } from "@/lib/server/db";
import { getAiMarker } from "./ai-client";
import { markWaitingAnswers, type AiScope } from "./ai-grading-service";

/**
 * Marks waiting written answers after the response has been sent, so nobody waits for the AI.
 * Safe to call often: answers already marked, flagged or being marked are skipped. Teacher pages
 * and the daily job call it too, which picks up whatever an earlier run did not reach.
 */
export function markWrittenAnswersAfterResponse(scope: AiScope): void {
  const marker = getAiMarker();
  if (!marker) return;
  after(async () => {
    try {
      await markWaitingAnswers(db, marker, scope, { limit: 100, budgetMs: 90_000 });
    } catch (error) {
      console.error("[ai-grading] run failed", error);
    }
  });
}
