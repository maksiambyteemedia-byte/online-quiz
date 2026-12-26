import { z } from "zod";
import { getExamQuestionContext } from "@/features/exams/queries";
import { readQuestionPaper } from "@/features/questions/paper-reader";
import { MAX_PAPER_PHOTOS } from "@/lib/domain/question-paper";
import { kindAllows } from "@/lib/exams/exam-kind";
import { authorizeRequest } from "@/lib/rbac/guards";
import { isAiConfigured } from "@/lib/server/anthropic";
import { audit } from "@/lib/server/audit";
import { clientIpFrom, userAgentFrom } from "@/lib/server/client-ip";
import { db } from "@/lib/server/db";
import { authErrorStatus, jsonError } from "@/lib/server/http";
import { rateLimit, rateLimitKey } from "@/lib/server/rate-limit";
import { RATE_LIMITS } from "@/lib/server/rate-limit-window";
import { isSameOriginRequest } from "@/lib/server/same-origin";

/** Reading a long paper takes a minute or more. */
export const maxDuration = 300;

const bodySchema = z.object({
  imageIds: z.array(z.string().min(1).max(64)).min(1).max(MAX_PAPER_PHOTOS),
});

/**
 * POST { imageIds } — the AI reads photos of a question paper (uploaded before through
 * /api/question-images) and answers with question drafts. Nothing is saved: the teacher checks
 * each draft and saves it with the normal question form. Unused photos are removed after a day.
 */
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/exams/[examId]/paper-draft">,
): Promise<Response> {
  if (!isSameOriginRequest(request.headers)) return jsonError(403, "Cross-site request blocked.");
  const authz = await authorizeRequest({ permission: "question:write" });
  if (!authz.ok) return jsonError(authErrorStatus(authz.reason), authz.error);
  const { user } = authz;

  const { examId } = await params;
  const context = await getExamQuestionContext(user, examId, null, new Date());
  if (!context) return jsonError(404, "Exam not found.");
  if (!context.permissions.canEditQuestions) {
    return jsonError(409, "The questions of this exam can no longer be changed.");
  }
  if (!isAiConfigured()) return jsonError(503, "Reading photos is not set up yet.");

  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return jsonError(400, `Add 1 to ${MAX_PAPER_PHOTOS} photos.`);
  const ids = [...new Set(body.data.imageIds)];

  const limit = await rateLimit(
    rateLimitKey("paper-draft:user", user.id),
    RATE_LIMITS.paperDraftsPerUser,
  );
  if (!limit.ok) return jsonError(429, "Too many papers in a short time. Please try again later.");

  // Only the teacher's own uploads; anything else is treated as missing.
  const images = await db.questionImage.findMany({
    where: { id: { in: ids }, uploadedById: user.id },
    select: { id: true, data: true },
  });
  const pages = ids.flatMap((id) => images.find((image) => image.id === id)?.data ?? []);
  if (pages.length !== ids.length) {
    return jsonError(404, "A photo is no longer available. Please add it again.");
  }

  const draft = await readQuestionPaper(pages, { written: kindAllows(context.exam.kind, "ESSAY") });
  await audit({
    actorId: user.id,
    action: "exam.paper_draft",
    entityType: "Exam",
    entityId: examId,
    metadata: { photos: pages.length, questions: draft?.questions.length ?? null },
    ip: clientIpFrom(request.headers),
    userAgent: userAgentFrom(request.headers),
  });
  if (!draft) {
    return jsonError(
      502,
      "The AI could not read this paper now. Try again, or use fewer or clearer photos.",
    );
  }
  if (draft.questions.length === 0) {
    return jsonError(
      422,
      draft.leftOut > 0
        ? "Only written questions were found, and this exam is MCQ only."
        : "No questions were found. Take the photo again: straight, sharp and in good light.",
    );
  }
  return Response.json({ ok: true, draft }, { headers: { "Cache-Control": "no-store" } });
}
