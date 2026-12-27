import { getExamQuestionContext } from "@/features/exams/queries";
import { kindAllows } from "@/lib/exams/exam-kind";
import { QUESTION_FILE_LIMITS, readQuestionFile } from "@/lib/questions/document/read-file";
import { authorizeRequest } from "@/lib/rbac/guards";
import { db } from "@/lib/server/db";
import { authErrorStatus, jsonError } from "@/lib/server/http";
import { rateLimit, rateLimitKey } from "@/lib/server/rate-limit";
import { RATE_LIMITS } from "@/lib/server/rate-limit-window";
import { isSameOriginRequest } from "@/lib/server/same-origin";
import { sameQuestionKey } from "@/lib/questions/same-question";
import type { QuestionFilePreview } from "@/features/questions/file-review";

export const maxDuration = 60;

const TOO_LARGE = "The file is larger than 4 MB. Make its pictures smaller or split it.";

/**
 * POST multipart/form-data { file } — reads the questions of a Word or PDF file and answers with
 * a preview. Neither the file nor the questions are saved: the teacher checks them first.
 */
export async function POST(
  request: Request,
  { params }: RouteContext<"/api/exams/[examId]/question-file">,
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
  const limit = await rateLimit(
    rateLimitKey("question-file:user", user.id),
    RATE_LIMITS.questionFilesPerUser,
  );
  if (!limit.ok) return jsonError(429, "Too many files in a short time. Please try again later.");

  const declaredSize = Number(request.headers.get("content-length") ?? 0);
  if (declaredSize > QUESTION_FILE_LIMITS.maxBytes + 64 * 1024) return jsonError(413, TOO_LARGE);
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return jsonError(400, "Choose a Word (.docx) or PDF file.");
  if (file.size > QUESTION_FILE_LIMITS.maxBytes) return jsonError(413, TOO_LARGE);

  const result = await readQuestionFile(file.name, new Uint8Array(await file.arrayBuffer()));
  if (!result.ok) return jsonError(422, result.error);

  const questions = result.questions.filter((q) => kindAllows(context.exam.kind, q.type));
  if (questions.length === 0) {
    return jsonError(422, "Only written questions were found, and this exam is MCQ only.");
  }
  const inExam = await db.examQuestion.findMany({
    where: { examId, ruleId: null },
    select: { question: { select: { stem: true, options: { select: { text: true } } } } },
  });
  const preview: QuestionFilePreview = {
    questions,
    warnings: result.warnings,
    leftOut: result.leftOut,
    writtenLeftOut: result.questions.length - questions.length,
    inExam: inExam.map((row) => sameQuestionKey(row.question)),
  };
  return Response.json({ preview }, { headers: { "Cache-Control": "no-store" } });
}
