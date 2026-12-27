import { recordProctorEvents, saveAnswers } from "@/features/attempts/attempt-service";
import { NO_STORE, authorizeStudentRequest, readJson } from "@/features/attempts/route-helpers";
import { finishResultsAfterResponse } from "@/features/grading/ai-queue";
import { proctorBatchSchema } from "@/lib/exams/attempt-rules";
import { audit } from "@/lib/server/audit";
import { clientIpFrom, userAgentFrom } from "@/lib/server/client-ip";
import { db } from "@/lib/server/db";
import { jsonError } from "@/lib/server/http";
import { rateLimit, rateLimitKey } from "@/lib/server/rate-limit";
import { RATE_LIMITS } from "@/lib/server/rate-limit-window";

/**
 * The student left the exam (or is back). Unsaved answers in the same request are stored first,
 * because a second leave closes the exam in this request (`Exam.closeOnLeave`).
 */
export async function POST(
  request: Request,
  ctx: RouteContext<"/api/attempts/[attemptId]/events">,
): Promise<Response> {
  const auth = await authorizeStudentRequest(request, { write: true });
  if (!auth.ok) return auth.response;
  const { attemptId } = await ctx.params;

  const limit = await rateLimit(
    rateLimitKey("events:attempt", attemptId),
    RATE_LIMITS.eventsPerAttempt,
  );
  if (!limit.ok) return jsonError(429, "Too many events.");

  const body = await readJson(request, 256 * 1024);
  if (body instanceof Response) return body;
  const parsed = proctorBatchSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "Malformed events.");
  const { events, answers } = parsed.data;

  const now = new Date();
  const who = { attemptId, studentId: auth.user.id, now };
  if (answers && answers.length > 0) await saveAnswers(db, { ...who, batch: { answers } });
  const result = await recordProctorEvents(db, { ...who, batch: { events } });
  if (!result) {
    // Time may have run out just now (then `saveAnswers` closed the attempt).
    finishResultsAfterResponse({ attemptId }, { submitted: attemptId });
    return jsonError(409, "This attempt is not in progress.");
  }
  if (result.closed) {
    finishResultsAfterResponse({ attemptId }, { submitted: attemptId });
    await audit({
      actorId: auth.user.id,
      action: "attempt.submit",
      entityType: "Attempt",
      entityId: attemptId,
      metadata: { reason: "VIOLATION", leaves: result.leaveCount },
      ip: clientIpFrom(request.headers),
      userAgent: userAgentFrom(request.headers),
    });
  }
  return Response.json(result, { headers: NO_STORE });
}
